# Which Noosphere package do I need?

For the server and wiki, start with the [Noosphere installer](../README.md#install).
For an existing server, pick the integration for your host below. The package
names all belong to the `@sweetsophia` scope.

| Host | npm package | What it provides |
| --- | --- | --- |
| OpenClaw | [openclaw-noosphere-memory](https://www.npmjs.com/package/@sweetsophia/openclaw-noosphere-memory) | [Memory tools, CLI and optional automatic recall](../openclaw-noosphere-memory/README.md) |
| OpenCode | [opencode-noosphere-memory](https://www.npmjs.com/package/@sweetsophia/opencode-noosphere-memory) | [Recall, draft saves and optional idle saves](../opencode-noosphere-memory/README.md) |
| Kilo Code | [kilocode-noosphere-memory](https://www.npmjs.com/package/@sweetsophia/kilocode-noosphere-memory) | [Recall, draft saves and optional idle saves](../kilocode-noosphere-memory/README.md) |
| Codex CLI or another MCP client | [noosphere-mcp](https://www.npmjs.com/package/@sweetsophia/noosphere-mcp) | [Local MCP server and guided Codex setup](../noosphere-mcp/README.md) |

[Hermes Agent](../hermes-noosphere-memory/README.md) uses the Python provider
archive attached to each GitHub Release.

## Packages the integrations use for you

| npm package | Purpose |
| --- | --- |
| [noosphere-injected-memory](https://www.npmjs.com/package/@sweetsophia/noosphere-injected-memory) | [Removes injected context](../noosphere-injected-memory/README.md) before saving content. The server uses it and OpenClaw bundles it. |
| [noosphere-opencode-plugin](https://www.npmjs.com/package/@sweetsophia/noosphere-opencode-plugin) | [OpenCode plugin API](../vendor/npm/noosphere-opencode-plugin/README.md) bundled by the OpenCode integration. |
| [noosphere-kilocode-plugin](https://www.npmjs.com/package/@sweetsophia/noosphere-kilocode-plugin) | [Kilo Code plugin API](../vendor/npm/noosphere-kilocode-plugin/README.md) bundled by the Kilo Code integration. |
| [noosphere-effect](https://www.npmjs.com/package/@sweetsophia/noosphere-effect) | [Effect with TOML 5](../vendor/npm/noosphere-effect/README.md). OpenCode and Kilo Code each pin the version their plugin API expects. |

For example, to give OpenCode access to your server, configure
`@sweetsophia/opencode-noosphere-memory`. Installing
`@sweetsophia/noosphere-opencode-plugin` alone supplies plugin development code
and registers no memory tools.

## For maintainers

The four integrations on npm and the injected-memory helper use
[coordinated publishing](COORDINATED-RELEASE.md#set-up-npm-trusted-publishing).
The other three packages are maintained forks. They follow their upstream
version lines and have separate [publication records](../vendor/toml5-candidate/RELEASE.md).
The [later plugin revisions](../vendor/zod-sdk-candidate/artifacts.json) keep
the two Effect versions under one npm name. Use the exact aliases in the
[OpenCode](../opencode-noosphere-memory/package.json) and
[Kilo Code](../kilocode-noosphere-memory/package.json) manifests. A fork's
`latest` tag can select a different revision.

The [shared REST client](../noosphere-client/README.md) ships inside the
OpenCode and Kilo Code adapters. It has no separate npm release. If
`npm audit signatures` reports a 404 for `@sweetsophia/noosphere-client`,
check the lockfile's `inBundle` entry and verify the enclosing adapter's
signature and provenance. A failed tree-wide audit leaves the rest of the
dependency tree unverified.

The three fork guides linked above are README sources for future package
versions. Use the first paragraph of each as the npm description and include
the guide as the root `README.md`. Preserve upstream documentation and license
notices. For GitHub Trusted Publishing, set the fork's
[`repository.url` to the publishing repository](https://docs.npmjs.com/trusted-publishers/).
Verify the archive, description and registry README after publication.
[npm updates its README on publication](https://docs.npmjs.com/about-package-readme-files/#updating-an-existing-package-readmemd-file).
Existing release hashes and archives stay fixed.
