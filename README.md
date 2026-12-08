# Inbox Check — inbox placement MCP

Inbox Check is free. Send a message from your usual email service to the test addresses and open the web report to see which providers placed it in the inbox or spam. From the first confirmed detection, Inbox Check schedules hourly folder checks for each eligible external copy for 24 hours. The report shows the observations and any folder changes. [Inbox placement methodology](https://check.live-direct-marketing.online/docs/methodology?lang=en#placement-history)

## Choose a connection

| What your agent needs | Where to start |
| --- | --- |
| A free, one-off inbox placement test in a client that supports Streamable HTTP | Connect to the [guest MCP endpoint](https://check.live-direct-marketing.online/mcp) without an account or API key. |
| A local stdio process or operations scoped to your Inbox Check account | Run the [npm client](https://www.npmjs.com/package/ldm-inbox-check-mcp) with the free API key from your Inbox Check account. |
| HTTP requests from an application or an agent with REST support | Read the [OpenAPI specification](https://check.live-direct-marketing.online/api/openapi.json) and the [guest integration manifest](https://check.live-direct-marketing.online/sdk/integration.json). |
| A2A discovery | Read the [A2A Agent Card](https://check.live-direct-marketing.online/.well-known/agent.json) for the service's advertised skills and REST or MCP bindings. |
| Instructions to build an agent workflow | Start with the [agent instructions](https://check.live-direct-marketing.online/llms.txt) and the [integration manifest](https://check.live-direct-marketing.online/sdk/integration.json). |

## Run your first guest test

Add the following to a client that accepts remote MCP servers. Choose Streamable HTTP and leave authentication unset. [MCP setup guide](https://check.live-direct-marketing.online/docs/mcp)

```json
{
  "mcpServers": {
    "inbox-check": { "url": "https://check.live-direct-marketing.online/mcp" }
  }
}
```

1. Ask “Which mailbox providers can I test?” Your agent can call `guest_providers_list({})` to see current availability.
2. Call `guest_tests_create` once with your sender email. Save the returned `token` and `send_to` addresses. The token grants access to the report. Keep it private.
3. Send your message to every returned address using the email service whose delivery you want to measure. An agent with permission to send can use that service. Otherwise it can give the addresses to the sender.
4. Poll `guest_tests_get` with the saved token. Read the observed folder and authentication results for each received copy. A `waiting` response means the check is still in progress.

## Use the local npm client

Choose `ldm-inbox-check-mcp` when your MCP client launches tools over stdio or you want access to operations allowed by your Inbox Check key. Use Node.js 18 or later. Sign in through the email link, open your account and supply the key as `INBOX_CHECK_API_KEY` in the environment of the process that starts the server. Use your client's secret settings when it manages that environment. [Inbox Check account](https://check.live-direct-marketing.online/account)

```json
{
  "mcpServers": {
    "inbox-check": {
      "command": "npx",
      "args": ["-y", "ldm-inbox-check-mcp"]
    }
  }
}
```

Start with the account lookup to check the key and its permitted providers. Create a manual test, send your message to `send_to`, then read the result with the same token. Use `tools/list` for the names available in your installed version.

| Published npm version | Check the account | Create a manual test | Read the result |
| --- | --- | --- | --- |
| `1.0.0` | `me_get({})` | `tests_create({})` | `tests_get({"token":"SAVED_TEST_TOKEN"})` |
| `0.1.0` through `0.1.3` | `inbox_check_me({})` | `inbox_check_create({})` | `inbox_check_status({"token":"SAVED_TEST_TOKEN"})` |

In `1.0.0`, choose `tests_create` for the manual workflow. The older name `inbox_check_create` in that release selects automatic mode, which requires `recipient_email`. Use `tests_auto_create` with that field when you want a seed selected for the recipient. [Published package versions](https://www.npmjs.com/package/ldm-inbox-check-mcp?activeTab=versions)

The local client uses `https://check.live-direct-marketing.online` by default. Set `INBOX_CHECK_BASE_URL` when connecting to your own Inbox Check deployment. Domain monitoring requires an eligible user-bound key. Webmail screenshots depend on the key's entitlement, provider availability and an explicit request in a supported workflow. [Managed operations](https://check.live-direct-marketing.online/docs/mcp)

## Related resources

- Browse the public listing in [awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers#marketing).
- For a sending integration, see the [LDM.delivery TypeScript SDK](https://github.com/live-direct-marketing/ldm-sdk-js).
- For email authentication and deliverability references, see [awesome-email-deliverability](https://github.com/live-direct-marketing/awesome-email-deliverability).

## License

MIT © Live Direct Marketing. [License](LICENSE)
