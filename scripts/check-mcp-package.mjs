import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Test the exact artifact that will be promoted, not a local dist directory.
// The unpacked package resolves the build's locked SDK from the parent project.
assert.ok([3, 4].includes(process.argv.length), 'usage: check-mcp-package.mjs <packed npm archive> [published 1.0.0 tarball]');
const project = fileURLToPath(new URL('../', import.meta.url));
const unpacked = mkdtempSync(join(project, '.mcp-package-check-'));
const baseline = JSON.parse(readFileSync(new URL('./fixtures/mcp-npm-1.0.0-contract.json', import.meta.url), 'utf8'));
const monitorPrefix = '/api/v1/monitoring';
const id = 'fixture/domain+1';
const domain = monitorPrefix + '/domains/' + encodeURIComponent(id);
const settings = { emailEnabled: false, webhookUrl: null, webhookSecret: null, digestFrequency: 'weekly',
  alertOnWarn: true, telegramEnabled: false };
const addDomain = { domain: 'example.test', enabledChecks: ['spf', 'mx'] };
const monitoring = [
  ['monitor_list_checks', 'monitor_domain_checks', 'GET', domain + '/checks', { id }],
  ['monitor_add_domain', 'monitor_domain_create', 'POST', monitorPrefix + '/domains', addDomain, addDomain],
  ['monitor_delete_domain', 'monitor_domain_delete', 'DELETE', domain, { id }],
  ['monitor_get_latest_check', 'monitor_domain_latest', 'GET', domain + '/latest', { id }],
  ['monitor_list_domains', 'monitor_domain_list', 'GET', monitorPrefix + '/domains', {}],
  ['monitor_pause_domain', 'monitor_domain_pause', 'POST', domain + '/pause', { id, reason: 'maintenance' }, { reason: 'maintenance' }],
  ['monitor_resume_domain', 'monitor_domain_resume', 'POST', domain + '/resume', { id }],
  ['monitor_run_check', 'monitor_domain_run', 'POST', domain + '/run', { id }],
  ['monitor_get_settings', 'monitor_settings_get', 'GET', monitorPrefix + '/settings', {}],
  ['monitor_update_settings', 'monitor_settings_update', 'PATCH', monitorPrefix + '/settings', settings, settings],
];
const requests = [];
const created = new Set();
const reads = new Map();
const fixtureKey = 'fixture-key';
const upstream = createServer(async (req, res) => {
  const reply = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  const readOnly = req.headers.authorization === 'Bearer read-only-fixture-key';
  if (req.headers.authorization !== 'Bearer ' + fixtureKey && !readOnly) {
    return reply(401, { code: 'invalid_api_key' });
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  const route = url.pathname;
  let input;
  if (['POST', 'PATCH'].includes(req.method)) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (chunks.length) input = JSON.parse(Buffer.concat(chunks).toString());
  }
  requests.push({ method: req.method, route, input, query: url.search });
  if (route.startsWith(monitorPrefix)) {
    if (readOnly && req.method !== 'GET') return reply(403, { code: 'scope_required' });
    if (route.startsWith(monitorPrefix + '/domains/foreign')) return reply(404, { code: 'not_found' });
    if (req.method === 'POST' && route === monitorPrefix + '/domains' && typeof input?.domain !== 'string')
      return reply(400, { code: 'validation_failed' });
    if (req.method === 'PATCH' && route === monitorPrefix + '/settings'
      && input?.emailEnabled !== undefined && typeof input.emailEnabled !== 'boolean')
      return reply(400, { code: 'validation_failed' });
    // This local fixture records the request only. No add/delete/run action
    // executes against a real REST server, even for the nominal test cases.
    return reply(200, { fixture: true });
  }
  if (req.method === 'GET' && route === '/api/v1/tests') return reply(200, { items: [] });
  if (route === '/api/v1/me' && req.method === 'GET') return reply(200, { tier: 'basic' });
  if (req.method === 'POST' && (route === '/api/v1/tests' || route === '/api/v1/tests/auto')) {
    if (route.endsWith('/auto') && typeof input?.recipient_email !== 'string') {
      return reply(400, { code: 'validation_failed' });
    }
    const token = 'fixture-' + (created.size + 1);
    created.add(token);
    return reply(202, { token, status: 'waiting' });
  }
  if (req.method === 'GET' && route.endsWith('/timeline')) {
    const token = route.split('/').at(-2);
    return created.has(token) ? reply(200, { token, observations: [] }) : reply(404, { code: 'not_found' });
  }
  if (req.method === 'GET' && route.startsWith('/api/v1/tests/')) {
    const token = route.split('/').at(-1);
    if (!created.has(token)) return reply(404, { code: 'not_found' });
    const readCount = reads.get(token) ?? 0;
    reads.set(token, readCount + 1);
    return reply(200, readCount === 0
      ? { token, status: 'waiting', results: [] }
      : { token, status: 'done', results: [{ placement: 'inbox', received_at: '2026-01-01T00:00:00Z' }] });
  }
  return reply(404, { code: 'not_found' });
});
try {
  execFileSync('tar', ['-xzf', resolve(process.argv[2]), '-C', unpacked]);
  const manifest = JSON.parse(readFileSync(join(unpacked, 'package/package.json'), 'utf8'));
  assert.equal(manifest.name, 'ldm-inbox-check-mcp');
  assert.equal(manifest.bin[manifest.name], 'dist/index.js');
  const bin = join(unpacked, 'package', manifest.bin[manifest.name]);

  await new Promise((ok, fail) => upstream.listen(0, '127.0.0.1', ok).once('error', fail));
  const env = { INBOX_CHECK_BASE_URL: 'http://127.0.0.1:' + upstream.address().port };
  const noKey = spawnSync(process.execPath, [bin], { env, encoding: 'utf8', timeout: 5000 });
  assert.ifError(noKey.error);
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr, /INBOX_CHECK_API_KEY is required/);

  async function withClient(key, test, executable = bin) {
    const client = new Client({ name: 'npm-artifact-check', version: '1' });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [executable], env: { ...env, INBOX_CHECK_API_KEY: key }, stderr: 'pipe',
    });
    try {
      await client.connect(transport, { timeout: 5000 });
      await test(client);
    } finally {
      await transport.close();
    }
  }
  const text = (result) => JSON.parse(result.content[0].text);
  const call = (client, name, args) => client.callTool({ name, arguments: args }, undefined, { timeout: 5000 });

  async function checkMonitoringCalls(client) {
    for (const [name, , method, route, args, input] of monitoring) {
      const prior = requests.length;
      const result = await call(client, name, args);
      assert.equal(result.isError, undefined, name);
      assert.equal(text(result).fixture, true, name);
      assert.deepEqual(requests.slice(prior), [{ method, route, input, query: '' }], name);
    }
  }

  if (process.argv[3]) {
    const reference = resolve(process.argv[3]);
    const digest = 'sha512-' + createHash('sha512').update(readFileSync(reference)).digest('base64');
    assert.equal(digest, baseline.integrity);
    const refDir = mkdtempSync(join(unpacked, 'published-'));
    execFileSync('tar', ['-xzf', reference, '-C', refDir]);
    await withClient(fixtureKey, async client => {
      assert.equal(client.getServerVersion().version, '1.0.0');
      const { tools } = await client.listTools(undefined, { timeout: 5000 });
      assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(baseline.tools));
      for (const tool of tools) assert.deepEqual(tool.inputSchema, baseline.tools[tool.name].inputSchema, tool.name);
      await checkMonitoringCalls(client);
    }, join(refDir, 'package', 'dist', 'index.js'));
    requests.length = 0;
  }

  await withClient(fixtureKey, async (client) => {
    assert.equal(client.getServerVersion().version, manifest.version);
    const { tools } = await client.listTools(undefined, { timeout: 5000 });
    const schema = (name) => {
      const tool = tools.find((item) => item.name === name);
      assert.ok(tool, 'missing tool ' + name);
      return tool.inputSchema;
    };
    assert.equal(new Set(tools.map(t => t.name)).size, tools.length);
    const catalogText = readFileSync(join(unpacked, 'package/dist/tools.generated.js'), 'utf8');
    const start = catalogText.indexOf('GENERATED_TOOLS = [') + 'GENERATED_TOOLS = '.length;
    const end = catalogText.lastIndexOf('];') + 1;
    const packed = new Map(JSON.parse(catalogText.slice(start, end)).map(t => [t.name, t]));
    for (const [name, old] of Object.entries(baseline.tools)) {
      const current = schema(name);
      const target = packed.get(name);
      assert.deepEqual(target.http, {
        method: old.method,
        // The only deliberate 1.0.0 route change restores the manual alias.
        path: name === 'inbox_check_create' ? '/api/v1/tests' : old.path,
      }, name);
      for (const [param, spec] of Object.entries(old.inputSchema.properties)) {
        assert.equal(current.properties[param]?.type, spec.type, name + ':' + param);
      }
    }
    for (const [alias, canonical] of monitoring) {
      assert.deepEqual(schema(alias), schema(canonical), alias);
      assert.deepEqual(packed.get(alias).http, packed.get(canonical).http, alias);
    }
    assert.ok(schema('monitor_add_domain').required.includes('domain'));
    assert.equal(schema('monitor_update_settings').properties.emailEnabled.type, 'boolean');
    assert.equal(schema('tests_list').required.length, 0);
    assert.equal(schema('inbox_check_list').required.length, 0);
    const manual = schema('tests_create');
    const auto = schema('tests_auto_create');
    assert.deepEqual(schema('inbox_check_create'), manual);
    assert.equal(manual.properties.providers?.type, 'array', 'manual tools must advertise a provider list');
    assert.equal(manual.properties.recipient_email.format, 'email');
    assert.ok(!manual.required.includes('recipient_email'));
    assert.equal(auto.properties.recipient_email.format, 'email');
    assert.ok(auto.required.includes('recipient_email'));
    assert.ok(!Object.hasOwn(auto.properties, 'providers'));

    const profile = await call(client, 'me_get', {});
    assert.equal(profile.isError, undefined);
    assert.equal(text(profile).tier, 'basic');

    const legacy = { providers: ['gmail', 'outlook'] };
    const explicit = { recipient_email: 'sender@example.test', providers: ['gmail'], screenshots: false, idempotency_key: 'fixture-key-1' };
    const recipientOnly = { recipient_email: 'sender@example.test' };
    const automatic = { recipient_email: 'recipient@example.test', sender_email: 'sender@example.test' };
    for (const [name, args] of [['inbox_check_create', legacy], ['tests_create', explicit], ['inbox_check_create', recipientOnly], ['tests_auto_create', automatic]]) {
      const result = await call(client, name, args);
      assert.equal(result.isError, undefined, name);
      const { token } = text(result);
      assert.equal(text(result).status, 'waiting');
      assert.equal(text(await call(client, 'tests_get', { token })).status, 'waiting');
      const final = text(await call(client, 'tests_get', { token }));
      assert.equal(final.status, 'done');
      assert.ok(final.results[0].received_at);
    }
    const missing = await call(client, 'tests_auto_create', { sender_email: 'sender@example.test' });
    assert.equal(missing.isError, true);
    assert.equal(text(missing).status, 400);
    assert.equal(created.size, 4);
    assert.deepEqual(requests.filter(({ method }) => method === 'POST').map(({ query, ...req }) => req), [
      { method: 'POST', route: '/api/v1/tests', input: legacy },
      { method: 'POST', route: '/api/v1/tests', input: explicit },
      { method: 'POST', route: '/api/v1/tests', input: recipientOnly },
      { method: 'POST', route: '/api/v1/tests/auto', input: automatic },
      { method: 'POST', route: '/api/v1/tests/auto', input: { sender_email: 'sender@example.test' } },
    ]);
    const listArgs = { limit: 10, cursor: 'fixture-cursor', status: 'done' };
    for (const name of ['tests_list','inbox_check_list']) {
      const l = await call(client, name, listArgs);
      assert.equal(l.isError, undefined);
      assert.equal(requests.at(-1).route, '/api/v1/tests');
      assert.deepEqual(Object.fromEntries(new URLSearchParams(requests.at(-1).query)),
        { limit: '10', cursor: 'fixture-cursor', status: 'done' });
    }
    await checkMonitoringCalls(client);
    const prior = requests.length;
    const missingId = await call(client, 'monitor_delete_domain', {});
    assert.equal(missingId.isError, true);
    assert.equal(text(missingId).code, 'missing_required_arg');
    assert.equal(requests.length, prior);
    for (const [name, args, status] of [
      ['monitor_add_domain', {}, 400],
      ['monitor_update_settings', { emailEnabled: 'not-a-boolean' }, 400],
      ['monitor_delete_domain', { id: 'foreign' }, 404],
    ]) {
      const result = await call(client, name, args);
      assert.equal(result.isError, true, name);
      assert.equal(text(result).status, status, name);
    }
  });
  await withClient(fixtureKey, async (client) => {
    const { tools } = await client.listTools();
    const schema = name => tools.find(tool => tool.name === name).inputSchema;
    for (const name of ['tests_create', 'tests_auto_create', 'tests_get', 'inbox_check_create', 'inbox_check_status']) {
      assert.equal(schema(name).properties.agent.type, 'boolean');
      assert.ok(!schema(name).required.includes('agent'));
    }
    assert.deepEqual(schema('tests_timeline').required, ['token']);
    const args = { recipient_email: 'sender@example.test', providers: ['gmail'] };
    const created = await call(client, 'tests_create', { ...args, agent: true });
    assert.equal(created.isError, undefined);
    assert.deepEqual(requests.at(-1), { method: 'POST', route: '/api/v1/tests', input: args, query: '?agent=true' });
    const { token } = text(created);
    await call(client, 'tests_get', { token, agent: true });
    assert.equal(requests.at(-1).query, '?agent=true');
    const timeline = await call(client, 'tests_timeline', { token });
    assert.equal(timeline.isError, undefined);
    assert.deepEqual(text(timeline), { token, observations: [] });
    assert.equal(text(await call(client, 'tests_timeline', { token: 'foreign' })).status, 404);
  });

  await withClient('read-only-fixture-key', async client => {
    const result = await call(client, 'monitor_delete_domain', { id });
    assert.equal(result.isError, true);
    assert.equal(text(result).status, 403);
  });
  await withClient('rejected-fixture-key', async (client) => {
    const prior = requests.length;
    const result = await call(client, 'monitor_add_domain', addDomain);
    assert.equal(result.isError, true);
    assert.equal(text(result).status, 401);
    assert.equal(requests.length, prior);
  });
  console.log('Packed MCP contract passed: all 32 legacy names and route contracts, 10 monitoring alias dispatches, manual/auto, reports and auth.');
} finally {
  if (upstream.listening) {
    upstream.closeAllConnections();
    await new Promise((ok) => upstream.close(ok));
  }
  rmSync(unpacked, { recursive: true, force: true });
}
