# @sweetsophia/noosphere-effect

Fork of Effect with TOML 5 for Noosphere’s OpenCode and Kilo Code integrations.

**Setting up memory?** Choose [OpenCode](https://www.npmjs.com/package/@sweetsophia/opencode-noosphere-memory)
or [Kilo Code](https://www.npmjs.com/package/@sweetsophia/kilocode-noosphere-memory).
Each integration selects its compatible Effect build automatically.
For general Effect development, see the [upstream Effect project](https://effect.website/).

## Why there are two versions

The host plugin APIs depend on different Effect beta releases. Both upstream
versions request TOML 4. The maintained builds pin `toml@5.0.1` in the
manifest so downstream installs use the same parser.

| Noosphere 1.15.5 integration | Upstream Effect | Maintained version |
| --- | --- | --- |
| OpenCode | `4.0.0-beta.65` | `4.0.0-beta.65-noosphere.3` |
| Kilo Code | `4.0.0-beta.57` | `4.0.0-beta.57-noosphere.4` |

The Kilo Code build adds the missing `SchemaErrorTypeId` declaration and
adjusts the existing TypeScript declaration map. Both builds retain the
upstream runtime code. TOML tables have a null
prototype, and integers outside the safe JavaScript number range fail to
parse with the default options. Use `Object.hasOwn(table, key)` to check keys.

[MIT-licensed upstream package](https://www.npmjs.com/package/effect) ·
[Reviewed patches and compatibility notes](https://github.com/SweetSophia/noosphere/tree/v1.15.5/vendor/toml5-candidate) ·
[Report a Noosphere integration issue](https://github.com/SweetSophia/noosphere/issues)
