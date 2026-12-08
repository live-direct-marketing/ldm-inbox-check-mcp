# Build and test the public Inbox Check client

Use Node.js 20 (the release build uses Node.js 20) and npm. The existing npm
package also supports Node.js 18 and later. The source in each version tag is
the client shipped by that npm release, with its compiler and SDK locked. The
Internet is needed for installing public dependencies. The archived executable
tests then talk to an isolated loopback fixture; they do not send mail or use a
live API key.

```sh
npm ci --ignore-scripts
npm run build
mkdir -p .release-check
npm pack --ignore-scripts --pack-destination .release-check
python3 scripts/mcp-release.py normalize --archive .release-check/ldm-inbox-check-mcp-*.tgz
node scripts/check-mcp-package.mjs .release-check/ldm-inbox-check-mcp-*.tgz
python3 scripts/test-mcp-release.py .release-check/ldm-inbox-check-mcp-*.tgz
python3 scripts/mcp-release.py source-match --archive .release-check/ldm-inbox-check-mcp-*.tgz --server server.json --source .
```

Open [the published package](https://www.npmjs.com/package/ldm-inbox-check-mcp),
[connection instructions](https://check.live-direct-marketing.online/docs/mcp),
or [the report example](https://check.live-direct-marketing.online/docs/example-report).
To verify a published release from the same Git tag:

```sh
python3 scripts/mcp-release.py published --version "$(node -p 'require("./package.json").version')" --server server.json
```

The public workflow validates the tag and publishes the Registry card by
GitHub OIDC. It never writes to the npm registry. The historic source and
version tags remain available.
