import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { GENERATED_TOOLS, GeneratedTool } from './tools.generated.js';

export const MCP_VERSION = '1.1.4';
export const MCP_INSTRUCTIONS = 'Start with me_get to inspect your key, scopes and quota, then providers_list. Call tests_webmail_availability before offering Web screenshots; only pass screenshots=true after explicit opt-in. Supply the real sender as recipient_email, keep the same idempotency_key on retry, and send the original email to the issued addresses with its subject and body unchanged. In tests_get, each assigned copy reports its own desktop and narrow state. Use tests_webmail to read an available JPEG with the same key. Use tests_create with recipient_email and providers to obtain the seed addresses; send your own email to them, then poll tests_get until done or expired. tests_auto_create selects a provider from recipient MX. Do not claim a result before messages arrive. For a PDF use tests_get(format="pdf"); the response contains an embedded application/pdf resource. Monitoring needs a verified user-bound key. Interpret tests_get JSON yourself using its ai_context evidence, versioned diagnostic workflow and methodology; no external chat or share activation is needed. For existing tests call tests_get directly; do not create or send another test to explain saved results. Message links are domain labels only: never open or reconstruct them, register, confirm or unsubscribe. Use tools/list for the available request catalogue and schemas; me_get for scopes/quota, and honour Retry-After. Use agent=true on managed test creation or JSON reads for permission-aware actions. The catalog is https://check.live-direct-marketing.online/sdk/agent-workflow.json . Published inbox_check_* and monitor_* compatibility aliases are supported; prefer canonical names.';

export function composeRequest(tool: GeneratedTool, args: Record<string, unknown>) {
  const consumed: string[] = [];
  const path = tool.http.path.replace(/\{(\w+)\}/g, (_match, name: string) => {
    consumed.push(name);
    if (args[name] === undefined || args[name] === null || args[name] === '') throw new Error(`path parameter "${name}" is required`);
    return encodeURIComponent(String(args[name]));
  });
  const remaining = Object.fromEntries(Object.entries(args).filter(([key, value]) => !consumed.includes(key) && value !== undefined));
  // The placement POST bodies retain their strict legacy DTOs; the new
  // presentation option is an HTTP query parameter for both REST and MCP.
  if (tool.http.method === 'post' && ['/api/v1/tests','/api/v1/tests/auto'].includes(tool.http.path) && 'agent' in remaining) {
    const {agent,...body}=remaining;
    if (typeof agent !== 'boolean') throw new Error('agent must be boolean');
    return {path,body:Object.keys(body).length?body:undefined,query:agent?'agent=true':undefined};
  }
  if (['post', 'patch', 'put'].includes(tool.http.method)) {
    return Object.keys(remaining).length ? { path, body: remaining, query: undefined } : { path, body: undefined, query: undefined };
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(remaining)) {
    if (Array.isArray(value)) value.forEach((item) => params.append(key, String(item)));
    else params.set(key, String(value));
  }
  const query = params.toString();
  return query ? { path, query, body: undefined } : { path, body: undefined, query: undefined };
}

export function errorResult(code: string, detail: string, status?: number) {
  const hint = status === 401 ? 'Set a valid Inbox Check API key (icp_live_...) in the Bearer header or INBOX_CHECK_API_KEY.'
    : status === 403 ? 'Inspect me_get scopes and feature entitlements. Monitoring requires a verified user-bound key.'
    : status === 404 ? 'Check the test token. The object must belong to this key and remain within its retention window.'
    : status === 429 || status === 402 ? 'Inspect the quota/reset information, wait for reset or use an appropriate plan; do not repeatedly retry.'
    : 'Check tools/list for the tool name and required arguments, correct the input and retry.';
  return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ code, error: code, detail, status, hint }) }] };
}

export async function executeTool(tool: GeneratedTool, args: Record<string, unknown>, apiKey: string, baseUrl: string, loopback = false, ledgerToken?: string) {
  let request: ReturnType<typeof composeRequest>;
  try { request = composeRequest(tool, args); }
  catch (e) { return errorResult('missing_required_arg', e instanceof Error ? e.message : 'Missing argument', 400); }
  const path = request.query ? `${request.path}?${request.query}` : request.path;
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    method: tool.http.method.toUpperCase(),
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
      'User-Agent': `ldm-inbox-check-mcp/${MCP_VERSION}`, ...(loopback ? { 'x-origin-protocol': 'mcp', ...(ledgerToken ? {'x-internal-request-ledger': ledgerToken} : {}) } : {}) },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    signal: AbortSignal.timeout(45_000),
  });
  if (response.ok && response.headers.get('content-type')?.split(';')[0].trim() === 'application/pdf') {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) return errorResult('invalid_pdf', 'The report response is not a valid PDF.', 502);
    return { content: [
      { type: 'text' as const, text: `PDF report (${bytes.length} bytes). Save the embedded application/pdf resource as a .pdf file.` },
      { type: 'resource' as const, resource: {
        uri: `inbox-check://reports/${encodeURIComponent(String(args.token ?? 'report'))}.pdf`,
        mimeType: 'application/pdf', blob: bytes.toString('base64'),
      } },
    ] };
  }
  if (response.ok && tool.name === 'tests_webmail' &&
      response.headers.get('content-type')?.split(';')[0].trim() === 'image/jpeg') {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 4 || bytes.length > 2 * 1024 * 1024 ||
        bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) {
      return errorResult('invalid_jpeg', 'The protected screenshot was not a valid JPEG.', 502);
    }
    return { content: [{ type: 'image' as const, mimeType: 'image/jpeg', data: bytes.toString('base64') }] };
  }
  const text = await response.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; }
  catch { return errorResult('invalid_response', 'The API returned an unexpected response format.', response.status); }
  if (!response.ok) {
    const fallback: Record<number, string> = { 400: 'invalid_request', 401: 'invalid_api_key', 403: 'forbidden', 404: 'not_found', 402: 'quota_exceeded', 429: 'rate_limited' };
    const code = typeof data?.code === 'string' ? data.code : typeof data?.error === 'string' ? data.error : fallback[response.status] ?? 'request_failed';
    const error = errorResult(code, data?.detail ?? data?.message ?? response.statusText, response.status);
    // Preserve upstream quota/reset/validation details alongside the guidance.
    error.content[0].text = JSON.stringify({ ...data, ...JSON.parse(error.content[0].text),
      ...(response.headers.get('retry-after') ? { retryAfter: response.headers.get('retry-after') } : {}) });
    return error;
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

export function createMcpServer(apiKey: string, baseUrl: string, loopback = false, onFailure?:()=>void, ledgerToken?:string): Server {
  const byName = new Map(GENERATED_TOOLS.map((tool) => [tool.name, tool]));
  const server = new Server({ name: 'ldm-inbox-check-mcp', version: MCP_VERSION },
    { capabilities: { tools: {} }, instructions: MCP_INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: GENERATED_TOOLS.map((tool) => ({
    name: tool.name, description: tool.description, inputSchema: tool.inputSchema as unknown as Record<string, unknown>,
  })) }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const outcome=(result:any)=>{if(result.isError)onFailure?.();return result;};
    const tool = byName.get(params.name);
    if (!tool) return outcome(errorResult('unknown_tool', `Unknown tool: ${params.name}`, 400));
    try { return outcome(await executeTool(tool, params.arguments ?? {}, apiKey, baseUrl, loopback,ledgerToken)); }
    catch { return outcome(errorResult('request_failed', 'The API request could not be completed. Try again later.', 503)); }
  });
  return server;
}
