# @sweetsophia/noosphere-opencode-plugin

Fork of @opencode-ai/plugin for the Noosphere OpenCode integration, with pinned Effect and Zod dependencies.

**Setting up memory?** Install [@sweetsophia/opencode-noosphere-memory](https://www.npmjs.com/package/@sweetsophia/opencode-noosphere-memory)
and follow the [OpenCode setup guide](https://github.com/SweetSophia/noosphere/blob/master/opencode-noosphere-memory/README.md).
That integration registers the memory tools and connects to your Noosphere server.
This package provides the plugin API it uses.

## Why this fork exists

The original [@opencode-ai/plugin 1.15.5](https://github.com/anomalyco/opencode/tree/v1.15.5/packages/plugin) depends on
an Effect release that selects TOML 4. Noosphere uses a maintained Effect build
with TOML 5. The dependency is explicit so it survives installation in another
project. The plugin runtime code comes from upstream under the
[MIT license](https://github.com/SweetSophia/noosphere/blob/master/opencode-noosphere-memory/NOTICE).

Noosphere 1.15.5 bundles `1.15.5-noosphere.4` as `@opencode-ai/plugin` with
its matching host SDK. This revision pins Zod 4.6.7 and
`@sweetsophia/noosphere-effect@4.0.0-beta.65-noosphere.3`. Installing this fork's
`latest` tag separately can select a different dependency graph.

[Reviewed dependencies and hashes](https://github.com/SweetSophia/noosphere/blob/v1.15.5/vendor/zod-sdk-candidate/artifacts.json) ·
[Report a Noosphere integration issue](https://github.com/SweetSophia/noosphere/issues)
