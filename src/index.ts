#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer, MCP_VERSION } from './bridge.js';

const key = process.env.INBOX_CHECK_API_KEY;
if (!key) {
  process.stderr.write('INBOX_CHECK_API_KEY is required. Create an account, verify email and obtain a key at https://check.live-direct-marketing.online/account\n');
  process.exit(1);
}
const baseUrl = process.env.INBOX_CHECK_BASE_URL || 'https://check.live-direct-marketing.online';
const server = createMcpServer(key, baseUrl);
await server.connect(new StdioServerTransport());
process.stderr.write(`ldm-inbox-check-mcp ${MCP_VERSION} connected\n`);
