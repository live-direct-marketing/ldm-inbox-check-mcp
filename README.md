# Free inbox placement MCP for AI agents

**Inbox Check is free.** Use hosted MCP without an account or API key. The npm package runs locally over stdio and uses a free API key from your Inbox Check account.

**See where your own email lands.** Send it to the returned test addresses from your normal mail service. The web report shows which observed copies reached the inbox, spam, or another folder, plus SPF, DKIM and DMARC when measured. The report link is available for seven days.

| Choose a connection | What you need |
| --- | --- |
| [Run locally with npm](#run-local-stdio) | npx and a free key from [Account](https://check.live-direct-marketing.online/account). |
| [Try hosted MCP over HTTP](#try-hosted-mcp) | An assistant that supports Streamable HTTP. No key or account. |

[Setup instructions](https://check.live-direct-marketing.online/docs/mcp?utm_source=npm&utm_medium=referral&utm_campaign=inbox_placement&utm_content=package_readme) · [Example report](https://check.live-direct-marketing.online/docs/example-report) · [Methodology](https://check.live-direct-marketing.online/docs/methodology?lang=en)

### Run local stdio

**Use this npm package.** This is a local stdio MCP server for managed checks, reports and monitoring. Sign in by email and get your API key from [Account](https://check.live-direct-marketing.online/account). Set `INBOX_CHECK_API_KEY` in your MCP client's environment. Keep the key private.

```json
{
  "mcpServers": {
    "inbox-check": {
      "command": "npx",
      "args": ["-y", "ldm-inbox-check-mcp"],
      "env": { "INBOX_CHECK_API_KEY": "YOUR_INBOX_CHECK_API_KEY" }
    }
  }
}
```

Ask “Is my Inbox Check key connected, and how many checks can I run?” Start with `me_get`, which reports remaining quota without creating a test. To ask “Does this message land in the inbox or spam at Gmail and Outlook?”, use `tests_create` with chosen `providers`. Use `providers_list` to see the available providers for your key before creating the test.

Send your own approved email to the returned test addresses, then poll `tests_get` for the same token. Creating the test does not send anything. Pending means placement has not been measured. A test that receives no copy cannot tell you where your message landed. `tests_get` with `format: "pdf"` returns an embedded PDF resource on package versions that support this format.

Example request: “Check my draft with the available Gmail and Outlook test mailboxes. Show the addresses and wait for me to send it. Then read that same test and tell me what was actually observed, including any gaps.”

Example answer (illustrative, not a live result): “The Gmail copy was first confirmed in Inbox at 10:03 UTC and was still in Inbox at 11:03 UTC. The 12:03 check did not confirm a folder. No Outlook copy has been confirmed yet. This does not show where all recipients got the message.”

### Try hosted MCP

Add `https://check.live-direct-marketing.online/mcp` to an assistant that supports Streamable HTTP and leave authorization unset. Ask "Which mailbox providers can I test?" to call `guest_providers_list`. Then call `guest_tests_create` with `email` set to your sender address. Save its token, send your own approved message to the returned addresses from your normal mail service, and read the same test with `guest_tests_get`. Guest MCP cannot request screenshots.

The [Inbox Placement skill](https://check.live-direct-marketing.online/skills/inbox-placement/SKILL.md) describes the workflow for agents.

### What the test observes

- **Rotating test addresses.** An ordinary test selects one available test mailbox (seed) per provider, favoring the least used over the previous 24 hours. An address can still repeat. A permanent test link can reuse its assigned set.

- **Up to 24 hours of folder observations.** Each detected external copy has its own window from first confirmed detection. Hourly checks look for the same copy without sending again. The report shows only recorded observations and known changes, with gaps when a check cannot confirm placement. See the [placement history methodology](https://check.live-direct-marketing.online/docs/methodology?lang=en#placement-history).

- **Real webmail screenshots when available.** The browser form can offer an optional screenshot of the received message in a test mailbox. Managed MCP can request it only with an eligible key and available capacity. Guest MCP and guest REST cannot request screenshots. See the [webmail screenshot methodology](https://check.live-direct-marketing.online/docs/methodology?lang=en#webmail-methodology).

**Check a domain or website.** Run a one-time [domain check](https://check.live-direct-marketing.online/monitoring) without an account. With a free account and confirmed email, save a domain for recurring DNS and MX checks, plus website HTTP and TLS checks, roughly every six hours by default. This is separate from the 24-hour observation window for a test email.

### Manual and automatic checks

| Tool | What to use it for |
| --- | --- |
| `tests_create` | Choose one or more mailbox providers for a manual test. Pass `providers` and optionally your sender address as `recipient_email`. |
| `inbox_check_create` | Since 1.1.1, the compatibility name for the same manual test. On npm 1.0.0, this alias used the automatic route. Call `tests_create` for manual checks on either version. |
| `tests_auto_create` | Given a required `recipient_email`, pick one seed by the recipient domain's mail provider. Do not pass manual `providers` here. |

The five `inbox_check_*` compatibility names use the corresponding canonical schemas. From 1.1.1 onward, even a call to `inbox_check_create` with only `recipient_email` is manual. If your 1.0.0 integration deliberately used this alias for MX-based automatic selection, change the name to `tests_auto_create` before upgrading. API scopes, quota and ownership still apply. For other ways to integrate, see the [guest REST API and SDK](https://check.live-direct-marketing.online/docs#guest) or [A2A discovery card](https://check.live-direct-marketing.online/docs/a2a). This npm executable is stdio MCP.

### Domain monitoring compatibility

Since 1.1.1, the package keeps all ten `monitor_*` compatibility names from npm 1.0.0: `monitor_list_checks`, `monitor_add_domain`, `monitor_delete_domain`, `monitor_get_latest_check`, `monitor_list_domains`, `monitor_pause_domain`, `monitor_resume_domain`, `monitor_run_check`, `monitor_get_settings` and `monitor_update_settings`. New integrations should use their corresponding `monitor_domain_*` and `monitor_settings_*` names. Existing integrations can keep sending the same arguments, including `id`, `domain` and the existing settings fields. These tools still require a verified account key with the appropriate scope and are not available to guest MCP.

### Web screenshots for a manual test

Call `tests_webmail_availability` to check the service, processing slot and your key's entitlement before offering screenshots. Pass `screenshots: true` only after an explicit choice. Use the actual sender address and reuse the same `idempotency_key` for an identical manual retry. Keep the original subject and body. If Web screenshots are unavailable, ordinary control addresses may still work.

Use `tests_get` to read the observed folder and image status. Use `tests_webmail` with the same entitled API key, test token, copy `probeId` and Desktop or Narrow dimension to read an available image. Images expire within seven days of capture.

### Observed SMTP IP complaints
When available, tests_get and inbox_check_status include
domain_check.abuseipdb in their JSON text, plus a short ai_context reference.
It is an optional saved 30-day observation, not a new provider lookup. Older
reports, hidden or unknown IPs, and disabled deployments omit it. No provider
key is required. Do not infer a report about a particular domain, message,
recipient, Gmail spam action, or folder from complaints on a shared IP.
See `GET /api/v1/tests/{token}` in the [public OpenAPI reference](https://check.live-direct-marketing.online/api/openapi.json).

### Managed agent guidance and timeline

Pass `agent: true` to `tests_create`, `tests_auto_create` or a JSON `tests_get` call to request guidance for the current key. To read the recorded observations for the same test, call `tests_timeline` with its `token` and the creating key with `tests:read` access.

### Changelog

- **1.1.4 (npm)** adds the managed timeline and optional agent guidance to local stdio.

- **1.1.3 (npm)** — Public source and issue links, current setup and report example. Tool names, schemas, API routes, and permissions are unchanged.

- **1.1.2 (npm)** — Documentation and discovery metadata only. Tool names, schemas, routes and permissions are unchanged from 1.1.1. `inbox_check_create` remains manual. This package version does not change the separately deployed hosted MCP server.

[Public source for this release](https://github.com/live-direct-marketing/ldm-inbox-check-mcp/tree/v1.1.4) · [Report an issue](https://github.com/live-direct-marketing/ldm-inbox-check-mcp/issues)
