#!/usr/bin/env python3
"""Build/check the release contract from the exact npm tarball, never from latest."""
import argparse
import base64
import hashlib
import gzip
import io
import json
import re
import sys
import tarfile
import time
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

NAME = 'ldm-inbox-check-mcp'
ID = 'io.github.live-direct-marketing/inbox-check'
ORIGIN = 'https://check.live-direct-marketing.online'
REPO = f'https://github.com/live-direct-marketing/{NAME}'
RAW = f'https://raw.githubusercontent.com/live-direct-marketing/{NAME}'
NPM = 'https://registry.npmjs.org'
REGISTRY = 'https://registry.modelcontextprotocol.io/v0.1/servers/' + quote(ID, safe='')
PUBLISHER = 'io.modelcontextprotocol.registry/publisher-provided'
SOURCES = frozenset(('package-lock.json', 'tsconfig.json', 'src/index.ts', 'src/bridge.ts',
                     'src/tools.generated.ts'))
FILES = frozenset('package/' + path for path in (
    'README.md', 'LICENSE', 'package.json', 'dist/index.js', 'dist/bridge.js', 'dist/tools.generated.js'))


class Drift(ValueError):
    pass


def expect(condition, message):
    if not condition:
        raise Drift(message)


def digest(data):
    return 'sha512-' + base64.b64encode(hashlib.sha512(data).digest()).decode()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def fetch(url, limit=1_000_000):
    request = Request(url, headers={'User-Agent': 'inbox-check-release-verifier/1'})
    with urlopen(request, timeout=15) as response:
        data = response.read(limit + 1)
        expect(len(data) <= limit, f'Oversize response: {url}')
        return response.geturl(), data


def remote_json(url):
    return json.loads(fetch(url)[1])


def archive_contents(data, check_mode=True):
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        members = archive.getmembers()
        expect(len(members) == len(FILES) and {m.name for m in members} == FILES,
               'Unexpected, missing or duplicate npm archive files')
        expect(all(m.isfile() and m.size < 1_000_000 for m in members),
               'Non-regular or oversize npm archive member')
        if check_mode:
            expect(archive.getmember('package/dist/index.js').mode & 0o111, 'npm bin is not executable')
        return {m.name: archive.extractfile(m).read() for m in members}


def normalize(data):
    contents = archive_contents(data, check_mode=False)
    output = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=output, mtime=0) as encoded:
        with tarfile.open(mode='w', fileobj=encoded, format=tarfile.USTAR_FORMAT) as packed:
            for name, value in sorted(contents.items()):
                entry = tarfile.TarInfo(name)
                entry.mode = 0o755 if name == 'package/dist/index.js' else 0o644
                entry.size = len(value)
                packed.addfile(entry, io.BytesIO(value))
    return output.getvalue()


def payload_sha(data):
    contents = archive_contents(data)
    files = {path: hashlib.sha256(value).hexdigest() for path, value in contents.items()}
    manifest = json.dumps(files, sort_keys=True, separators=(',', ':')).encode()
    return hashlib.sha256(manifest).hexdigest()


def inspect(data):
    contents = archive_contents(data)
    package = json.loads(contents['package/package.json'])
    version = package['version']
    expect(bool(re.fullmatch(r'\d+\.\d+\.\d+', version)), 'Use a stable numeric patch version')
    expect(package['name'] == NAME and package['mcpName'] == ID, 'Unexpected package or MCP name')
    expect(package['bin'] == {NAME: 'dist/index.js'}, 'npm bin changed')
    expect(package['repository'] == {'type': 'git', 'url': 'git+' + REPO + '.git'}, 'Wrong npm repository')
    expect(package['bugs'] == {'url': REPO + '/issues'}, 'Wrong npm issues URL')
    expect(package['homepage'] == ORIGIN + '/docs/mcp', 'Wrong npm homepage')
    bridge = contents['package/dist/bridge.js'].decode()
    expect(re.search(r"MCP_VERSION = ['\"]" + re.escape(version) + r"['\"]", bridge),
           'Executable version disagrees with npm version')
    readme = contents['package/README.md'].decode()
    expect(f'{REPO}/tree/v{version}' in readme, 'README must identify the exact public source tag')
    configs = [json.loads(config) for config in re.findall(r'```json\s*\n(.*?)\n```', readme, re.S)]
    stdio = [cfg.get('mcpServers', {}).get('inbox-check', {}) for cfg in configs]
    expect(any(x == {'command': 'npx', 'args': ['-y', NAME],
                     'env': {'INBOX_CHECK_API_KEY': 'YOUR_INBOX_CHECK_API_KEY'}} for x in stdio),
           'Missing documented stdio configuration or key placeholder')
    tool_catalog = contents['package/dist/tools.generated.js'].decode()
    for tool in ('me_get', 'providers_list', 'tests_create', 'tests_get', 'tests_auto_create',
                 'inbox_check_create', 'inbox_check_status'):
        expect(re.search(r'\b' + tool + r'\b', readme) and re.search(r'\b' + tool + r'\b', tool_catalog + bridge),
               f'Readme/tool catalog disagreement on {tool}')
    for tool in ('guest_providers_list', 'guest_tests_create', 'guest_tests_get'):
        expect(re.search(r'\b' + tool + r'\b', readme), f'Missing HTTP guest example: {tool}')
        expect(not re.search(r'\b' + tool + r'\b', tool_catalog + bridge), f'Guest leaked into stdio: {tool}')
    expect(not re.search(r'`(?:start_test|get_test)`|@0\.7\.2', readme), 'Stale example in README')
    return package, contents


def server_for(package, data):
    version = package['version']
    return {
        '$schema': 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
        'name': ID,
        'description': 'Inbox placement MCP. Free hosted access without a key. Local stdio uses a free account API key.',
        'title': 'Inbox Check — Inbox Placement MCP & Email Deliverability',
        'websiteUrl': package['homepage'],
        'repository': {'url': REPO, 'source': 'github'},
        'version': version,
        'packages': [{
            'registryType': 'npm', 'registryBaseUrl': NPM, 'identifier': NAME, 'version': version,
            'transport': {'type': 'stdio'},
            'environmentVariables': [
                {'name': 'INBOX_CHECK_API_KEY', 'description': 'Free local stdio API key from Inbox Check Account.',
                 'isRequired': True, 'isSecret': True},
                {'name': 'INBOX_CHECK_BASE_URL', 'description': 'Override base URL for self-hosted deployments.',
                 'isRequired': False, 'default': ORIGIN},
            ],
        }],
        'remotes': [{'type': 'streamable-http', 'url': ORIGIN + '/mcp'}],
        '_meta': {'io.modelcontextprotocol.registry/publisher-provided': {
            'npmDistIntegrity': digest(data), 'npmArchiveSha256': hashlib.sha256(data).hexdigest(),
            'npmPayloadSha256': payload_sha(data),
            'packageSource': f'{REPO}/tree/v{version}', 'accountUrl': ORIGIN + '/account',
        }},
    }


def add_source_proof(expected, *, source=None, checked=None):
    if source is not None:
        hashes = {name: hashlib.sha256((source / name).read_bytes()).hexdigest() for name in sorted(SOURCES)}
    else:
        hashes = (checked or {}).get('_meta', {}).get(PUBLISHER, {}).get('sourceFilesSha256', {})
    expect(isinstance(hashes, dict) and set(hashes) == SOURCES
           and all(isinstance(h, str) and re.fullmatch(r'[0-9a-f]{64}', h) for h in hashes.values()),
           'Missing or invalid release source hashes')
    expected['_meta'][PUBLISHER]['sourceFilesSha256'] = hashes
    return expected


def verify_server(actual, expected):
    for field in ('$schema', 'name', 'version', 'description', 'title', 'websiteUrl', 'repository', 'remotes'):
        expect(actual.get(field) == expected[field], f'Registry manifest mismatch: {field}')
    packages = actual.get('packages', [])
    expect(len(packages) == 1, 'Expected exactly one npm distribution in server.json')
    pkg, want = packages[0], expected['packages'][0]
    for field in ('registryType', 'registryBaseUrl', 'identifier', 'version', 'transport'):
        expect(pkg.get(field) == want[field], f'Registry package mismatch: {field}')
    # Registry response omits JSON defaults, unlike the checked-in manifest.
    got_env = {x['name']: x for x in pkg.get('environmentVariables', [])}
    expect(len(pkg.get('environmentVariables', [])) == 2 and
           set(got_env) == {x['name'] for x in want['environmentVariables']}, 'Registry env names mismatch')
    key, base = got_env['INBOX_CHECK_API_KEY'], got_env['INBOX_CHECK_BASE_URL']
    expect(key.get('isSecret') is True and key.get('isRequired') is True, 'Registry key must be required/secret')
    expect(not base.get('isRequired') and base.get('default') == ORIGIN, 'Registry base URL mismatch')
    publisher = 'io.modelcontextprotocol.registry/publisher-provided'
    expect(actual.get('_meta', {}).get(publisher) == expected['_meta'][publisher], 'Registry source/SRI mismatch')


def npm_archive(version):
    npm = remote_json(f'{NPM}/{NAME}/{version}')
    expect(npm['version'] == version, 'Wrong npm version')
    url = f'{NPM}/{NAME}/-/{NAME}-{version}.tgz'
    expect(npm['dist']['tarball'] == url, 'Unexpected tarball URL')
    final, data = fetch(url)
    expect(final == url and digest(data) == npm['dist']['integrity'], 'Published tarball SRI mismatch')
    return npm, data


def public_link(url, expected_path, marker=None):
    final, html = fetch(url, limit=5_000_000)
    actual, intended = urlsplit(final), urlsplit(url)
    expect(actual.netloc == intended.netloc and actual.path.rstrip('/') == expected_path.rstrip('/'),
           f'Not an anonymously accessible final URL: {url} -> {final}')
    if marker:
        expect(marker.lower() in html.lower(), f'Unexpected page contents: {final}')


def verify_guest_docs():
    doc_url = ORIGIN + '/docs/mcp'
    public_link(doc_url, '/docs/mcp', b'guest_tests_create')
    public_link(ORIGIN + '/docs/example-report', '/docs/example-report', b'placement')
    data = remote_json(ORIGIN + '/api/mcp/guest-tools')
    # The guest registry projection can wrap the catalog in extra metadata.
    tools = data if isinstance(data, list) else data.get('tools', [])
    expect({x['name'] for x in tools} ==
           {'guest_providers_list', 'guest_tests_create', 'guest_tests_get'}, 'Guest catalog differs from docs')
    schemas = {tool['name']: tool['inputSchema'] for tool in tools}
    for name, required in [('guest_providers_list', []), ('guest_tests_create', ['email']), ('guest_tests_get', ['token'])]:
        schema = schemas[name]
        expect(schema.get('required', []) == required, f'Guest schema required arguments differ: {name}')
        for field in required:
            expect(schema['properties'][field]['type'] == 'string', f'Guest schema field type differs: {name}.{field}')
    expect('screenshots' not in schemas['guest_tests_create']['properties'], 'Guest schema has unexpected screenshots')
    guide = remote_json(ORIGIN + '/sdk/integration.json')['mcp']
    expect(guide['url'] == ORIGIN + '/mcp' and guide['transport'] == 'streamable-http'
           and guide['authentication'] == 'none' and set(guide['tools']) == set(schemas),
           'Published machine-readable guest guide differs from live catalog')
    expect(guide['config']['mcpServers']['inbox-check'] == {'type': 'http', 'url': ORIGIN + '/mcp'},
           'Published Claude Code config must declare guest HTTP and no authorization')


def verify_tag(version, expected, contents):
    tag = RAW + '/v' + version
    server = remote_json(tag + '/server.json')
    verify_server(server, expected)
    for name in ('README.md', 'LICENSE', 'package.json'):
        expect(fetch(tag + '/' + name)[1] == contents['package/' + name], f'Public tag differs on {name}')
    for name, sha in expected['_meta'][PUBLISHER]['sourceFilesSha256'].items():
        expect(hashlib.sha256(fetch(tag + '/' + name)[1]).hexdigest() == sha, f'Public source hash differs on {name}')
    public_link(REPO + '/tree/v' + version, '/live-direct-marketing/' + NAME + '/tree/v' + version,
                b'server.json')
    public_link(REPO + '/issues', '/live-direct-marketing/' + NAME + '/issues', b'Search issues')


def verify_remote(mode, version, candidate, server_path):
    npm, data = npm_archive(version)
    if candidate:
        expect(data == candidate.read_bytes(), 'Published npm archive differs from candidate')
    package, contents = inspect(data)
    for field in ('name', 'version', 'mcpName', 'repository', 'bugs', 'description', 'keywords', 'homepage'):
        expect(npm[field] == package[field], f'Published metadata differs from archive: {field}')
    proof = load(server_path) if server_path else remote_json(f'{RAW}/v{version}/server.json')
    expected = add_source_proof(server_for(package, data), checked=proof)
    verify_server(proof, expected)
    verify_tag(version, expected, contents)
    verify_guest_docs()
    expect(remote_json(f'{NPM}/{NAME}/latest')['version'] == version, 'npm latest not synchronized')
    if mode == 'published':
        verify_server(remote_json(REGISTRY + '/versions/latest')['server'], expected)
    print(f'{mode} PASS {NAME}@{version} SHA256={hashlib.sha256(data).hexdigest()} SRI={digest(data)}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['normalize', 'prepare', 'source-match', 'prepublish', 'pre-registry', 'published'])
    parser.add_argument('--archive', type=Path)
    parser.add_argument('--server', type=Path)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--version')
    parser.add_argument('--attempts', type=int, default=1)
    args = parser.parse_args()
    if args.mode == 'normalize':
        expect(args.archive, 'Provide --archive')
        normalized = normalize(args.archive.read_bytes())
        inspect(normalized)
        args.archive.write_bytes(normalized)
        return
    if args.mode == 'source-match':
        expect(args.archive and args.server, 'Provide --archive and --server')
        data = args.archive.read_bytes()
        package, _ = inspect(data)
        expect(args.source, 'Provide --source for source reproduction')
        saved = load(args.server)
        expect(saved['version'] == package['version'], 'Rebuilt package version mismatch')
        expect(saved['_meta'][PUBLISHER]['npmPayloadSha256'] == payload_sha(data), 'Rebuilt package file bytes differ')
        expected = add_source_proof(server_for(package, data), source=args.source)
        expect(saved['_meta'][PUBLISHER]['sourceFilesSha256'] == expected['_meta'][PUBLISHER]['sourceFilesSha256'],
               'Tagged source hash disagrees with the accepted source')
        print('source-match PASS: reproduced payload files match the authoritative npm archive')
        return
    if args.mode in ('prepare', 'prepublish'):
        expect(args.archive and args.server, 'Provide --archive and --server')
        data = args.archive.read_bytes()
        package, contents = inspect(data)
        if args.mode == 'prepare':
            expect(args.source, 'Provide the allow-listed --source for candidate generation')
            expected = add_source_proof(server_for(package, data), source=args.source)
            args.server.write_text(json.dumps(expected, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        else:
            saved = load(args.server)
            expected = add_source_proof(server_for(package, data), checked=saved)
            verify_server(saved, expected)
            verify_tag(package['version'], expected, contents)
            verify_guest_docs()
        print(f'{args.mode} PASS {NAME}@{package["version"]} SHA256={hashlib.sha256(data).hexdigest()} SRI={digest(data)}')
        return
    expect(args.version and re.fullmatch(r'\d+\.\d+\.\d+', args.version), 'Provide exact --version')
    expect(1 <= args.attempts <= 6, 'Provide attempts from 1 to 6')
    for i in range(args.attempts):
        try:
            return verify_remote(args.mode, args.version, args.archive, args.server)
        except (ValueError, KeyError, OSError) as exc:
            print(f'{args.mode} NOT SYNCHRONIZED ({i+1}/{args.attempts}): {exc}', file=sys.stderr)
            if i + 1 == args.attempts:
                raise
            time.sleep(15)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, tarfile.TarError) as error:
        sys.exit(f'Release verification failed: {error}')
