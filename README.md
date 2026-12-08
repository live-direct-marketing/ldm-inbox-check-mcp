# Free inbox placement MCP for AI agents

Send a test email from your usual mail service and open the web report to see which providers placed it in the inbox or spam. Follow detected copies for up to 24 hours. Eligible browser tests can include a screenshot of the message in real webmail. Start free with hosted MCP, without an account or API key.

[Connect your agent to Inbox Check](https://check.live-direct-marketing.online/docs/mcp?utm_source=github&utm_medium=referral&utm_campaign=inbox_placement&utm_content=mcp_readme#guest-integration)

## Run your first guest test

Once connected, call `guest_providers_list({})` first to see which providers are available. Use a client that supports Streamable HTTP and leave authentication unset.

```json
{
  "mcpServers": {
    "inbox-check": { "url": "https://check.live-direct-marketing.online/mcp" }
  }
}
```

1. Call `guest_tests_create` once with your sender email. Save the returned `token`, `send_to` and `results_url`. Keep the token and report link private.
2. Send your approved message to every returned address using the sender you want to test. If the agent cannot send on your behalf, have it give you the addresses.
3. Call `guest_tests_get` with the saved token or open the web report. A waiting or partial result does not yet show where all copies landed.

Creating a test does not send email.

## What you can see

- **Web report by provider.** See the measured folder and available SPF, DKIM and DMARC results for each received copy. The private report link is available for seven days from test creation.
- **Real webmail screenshots.** In the browser test, request a screenshot of the real mailbox interface on supported providers when capture is available. Managed screenshot requests also depend on your key's access. Guest MCP has no screenshot tool. [Screenshot methodology](https://check.live-direct-marketing.online/docs/methodology?lang=en#webmail-methodology)
- **The same copy for up to 24 hours.** Hourly checks are scheduled from first confirmed detection of each eligible external copy, without resending the email. The report shows folder changes and leaves gaps when a check cannot confirm placement. [Placement history](https://check.live-direct-marketing.online/docs/methodology?lang=en#placement-history)
- **Rotating test addresses.** For a new test, Inbox Check selects one eligible address per available provider, favoring mailboxes assigned least often in the previous 24 hours. A single eligible mailbox can repeat. A permanent test-address link keeps its set while those mailboxes remain active.

## Check a sending domain

Run a [free one-time check of DNS, mail and website status](https://check.live-direct-marketing.online/domain-monitoring?lang=en). To monitor changes separately from the inbox test, set up domain monitoring and confirm your email. The default schedule checks about every six hours.

## Other ways to connect

| What you need | Where to start |
| --- | --- |
| Hosted Streamable HTTP MCP without an account | [Guest MCP endpoint](https://check.live-direct-marketing.online/mcp) |
| Plain HTTP requests | [OpenAPI specification](https://check.live-direct-marketing.online/api/openapi.json) and [guest integration manifest](https://check.live-direct-marketing.online/sdk/integration.json) |
| A2A discovery | [Agent Card](https://check.live-direct-marketing.online/.well-known/agent.json) for the available REST and MCP bindings |
| A downloadable agent workflow | [Inbox placement skill](https://check.live-direct-marketing.online/skills/inbox-placement/SKILL.md) and [agent instructions](https://check.live-direct-marketing.online/llms.txt) |
| Local stdio or account operations | [npm client](https://www.npmjs.com/package/ldm-inbox-check-mcp) with your Inbox Check API key |

## Use the local npm client

Use Node.js 18 or later. Get the free API key from your [Inbox Check account](https://check.live-direct-marketing.online/account) and set `INBOX_CHECK_API_KEY` in your client's private environment. Access to managed operations depends on the key.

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

Use `tools/list` to discover the names in your installed version.

| Published npm version | Check the account | Create a manual test | Read the result |
| --- | --- | --- | --- |
| `1.0.0` | `me_get({})` | `tests_create({})` | `tests_get({"token":"SAVED_TEST_TOKEN"})` |
| `0.1.0` through `0.1.3` | `inbox_check_me({})` | `inbox_check_create({})` | `inbox_check_status({"token":"SAVED_TEST_TOKEN"})` |

In `1.0.0`, `inbox_check_create` points to automatic single-provider mode. Use `tests_create` for a manual test, or `tests_auto_create` with `recipient_email` if you want automatic provider selection. Set `INBOX_CHECK_BASE_URL` only if you use your own deployment.

## Related resources

- [awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers#marketing)
- [LDM.delivery TypeScript SDK](https://github.com/live-direct-marketing/ldm-sdk-js) for sending
- [awesome-email-deliverability](https://github.com/live-direct-marketing/awesome-email-deliverability) for email authentication and deliverability references

MIT © Live Direct Marketing. [License](LICENSE)
