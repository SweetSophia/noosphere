# Noosphere Memory for OpenClaw

> **1.15.4 release candidate.** Wait for the
> [v1.15.4 release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.4)
> and all six installer assets before using the 1.15.4 commands below.
> For a current installation, follow the
> [published instructions](https://github.com/SweetSophia/noosphere/blob/master/README.md#install).

Connect OpenClaw to self-hosted Noosphere memory. Recall relevant knowledge,
save draft memories, and optionally inject recalled context into prompts.

## Quick start

You need a running Noosphere instance and a dedicated OpenClaw WRITE key. For a
new local setup, select OpenClaw in the [guided installer](https://github.com/SweetSophia/noosphere/blob/master/docs/INSTALLATION.md#guided-installation)
after confirming the [v1.15.4 release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.4)
has all six installer assets. The [auditable download](https://github.com/SweetSophia/noosphere/blob/master/docs/INSTALLATION.md#auditable-download)
explains checksum verification.

If Noosphere is already running, create an OpenClaw-specific WRITE key at
`/wiki/admin/keys` (not the bootstrap ADMIN key), then install the plugin:

```bash
openclaw plugins install npm:@sweetsophia/openclaw-noosphere-memory@1.15.4 --pin
```

If the host asks for capability consent, review the package and repeat the
command with `--accept-capabilities` only if you approve. Then
[configure the plugin](#configuration) with that key. See the
[full OpenClaw guide on GitHub](https://github.com/SweetSophia/noosphere/tree/master/openclaw-noosphere-memory)
for remote setup and configuration details.

## Configuration

Store API keys outside repository files. The plugin accepts a default API key and
per-agent keys:

```json5
{
  plugins: {
    entries: {
      "noosphere-memory": {
        enabled: true,
        config: {
          baseUrl: "http://127.0.0.1:6578",
          apiKey: { source: "file", provider: "noosphere-memory", id: "/apiKey" },
          autoRecall: true,
          autoProviders: ["noosphere"],
          maxInjectedMemories: 10,
          maxInjectedTokens: 1000,
          recallInjectionPosition: "system-prepend",
          autoRecallTimeoutMs: 5000
        }
      }
    }
  }
}
```

For multi-agent installs, prefer environment variables:

```bash
NOOSPHERE_API_KEY_CYLENA=noo_...
NOOSPHERE_API_KEY_SHODAN=noo_...
```

The plugin resolves keys in this order:

1. `NOOSPHERE_API_KEY_<AGENT_ID>`
2. `config.apiKeys[agentId]`
3. default `config.apiKey` / `OPENCLAW_NOOSPHERE_API_KEY` / `NOOSPHERE_API_KEY`

Use `OPENCLAW_NOOSPHERE_*` for OpenClaw-wide defaults on machines that also run
Opencode, Kilo Code, or Hermes. The generic `NOOSPHERE_*` variables remain
compatibility fallbacks.

### Remote origin binding

Loopback deployments (`localhost`, `127.0.0.0/8`, or `::1`) need no additional
configuration. For a remote deployment, bind the API credential to the exact
HTTPS origin in the protected OpenClaw process environment:

```bash
OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN=https://memory.example.com
```

The value is a single origin: scheme, host, and optional port only—no path,
query, fragment, or credentials. `NOOSPHERE_TRUSTED_ORIGIN` is the compatibility
fallback. The OpenClaw-specific variable takes precedence when both are set.

Keep this variable with the API key in the service environment. If you use
another administrator-controlled secret/configuration source, it must inject
the variable into the protected OpenClaw process environment. Do not put it in
plugin configuration: an actor able to change `config.baseUrl` must not also
authorize the replacement destination. Missing, malformed, or mismatched remote
origin configuration stops plugin initialization with a configuration error; it
never silently redirects authenticated requests to localhost. The client also
rejects HTTP redirects so credentialed request bodies cannot cross to another
origin.

## Tools

- `noosphere_recall` searches durable memory.
- `noosphere_get` retrieves one memory result by canonical ref or provider/id.
- `noosphere_save` creates a draft memory candidate.
- `noosphere_article_create` creates a curated wiki article.
- `noosphere_topics` lists visible topics for the caller's scopes.
- `noosphere_topic_create` creates a topic or subtopic. It requires an ADMIN
  Noosphere API key because topic taxonomy changes affect every caller.
- `noosphere_status` checks health/status. Full memory status requires ADMIN.

Scoped API keys can only assign scopes they already have. When a scoped key saves
without `restrictedTags`, Noosphere defaults the saved content to that key's
allowed scopes.

A narrow key is a READ or WRITE key whose `allowedScopes` contain only the agent,
project, or corpus segment that should be visible to that caller. Avoid using an
ADMIN key or a key with `*` scope for routine agent recall/save operations.

## Auto-Recall

To use `before_prompt_build`, set `autoRecall: true` and review the
[OpenClaw hook permissions](https://docs.openclaw.ai/plugins/hooks).
On OpenClaw 2026.11.10 the plugin needs `hooks.allowConversationAccess: true`
to read conversation content and `hooks.allowPromptModification` must not
be false. Older hosts may use `hooks.allowPromptInjection` instead.
Noosphere DB settings can further disable or tune auto-recall, but cannot
turn it on when the plugin config has `autoRecall: false`.

Auto-recall resolves the API key per agent for each hook invocation. This keeps
prompt-time recall within the same scope boundaries as explicit tool calls.

When `memoryCaptureInstructionsEnabled` is enabled, the hook keeps the static
`noosphere_save` guidance in the prompt when a successful recall returns no
matches. Empty responses that report a provider error still fail open and inject
nothing. This closes the clean recall-miss gap where agents previously received
no reminder to save genuinely new durable information. The guidance remains
advisory; it does not perform an automatic save.

This is the implemented Phase 0 behavior. The opt-in automatic-capture and
recall-enrichment phases are tracked in the
[Automatic Memory Capture and Recall Enrichment ADR](https://github.com/SweetSophia/noosphere/blob/master/docs/AUTOMATIC-MEMORY-CAPTURE-AND-ENRICHMENT-ADR.md).

## Corpus Supplement

The shared memory corpus supplement is disabled by default because some OpenClaw
hosts do not provide per-agent identity to corpus calls. To intentionally use the
default API key for shared corpus access, set:

```json5
{
  config: {
    allowDefaultCorpusSupplement: true
  }
}
```

Use a narrow default key if you enable this. The default corpus key should be
READ-only when the shared corpus is used for search only, and its scopes should
exclude private agent/project memory that other agents must not see.

## Verified guided install

For a new local setup, first confirm the [v1.15.4 release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.4)
has all six installer assets. This pinned launcher verifies its SHA-256 before
execution; see the [GitHub installation guide](https://github.com/SweetSophia/noosphere/blob/master/docs/INSTALLATION.md)
for upgrade behavior and other installation paths.

Review [OpenClaw permissions](https://github.com/SweetSophia/noosphere/blob/master/docs/OPENCLAW-OFFICIAL-PLUGIN-SETUP.md#review-openclaw-permissions)
before running the installer. If the host requires consent and you approve
the selected package, add `export NOOSPHERE_OPENCLAW_ACCEPT_CAPABILITIES=true`
inside the subshell just before the final command. This grants consent for
one installation.

**Selecting OpenClaw resets `autoRecall: false` to `true`.** With hook
access, prompts and recent turns can reach Noosphere after restart. A
fetched or cached disabled server setting suppresses recall. If the lookup
fails without a cached setting, the plugin uses its local configuration.
Current hosts keep their hook grants. Legacy-only hosts also get
`allowPromptInjection: true`. To prevent automatic queries, replace
`--with openclaw` with `--core-only` and keep `autoRecall: false` locally.

For an existing installation using a custom image, export `NOOSPHERE_IMAGE` explicitly
before running this block. The version-bound default does not reuse a persisted image automatically.

```bash
# Installer commit: 9b22b8684eaeba96f5541baf996b46cd5fd37a72
# Expected SHA-256: a972d016ba769acc92e8e10e418290fb380c6ab24d213fb9df747ae07259b65c
(
  set -e
  installer_dir="$(mktemp -d)"
  trap 'rm -rf "$installer_dir"' EXIT
  installer="$installer_dir/install.sh"
  backend="$installer_dir/install-openclaw.sh"
  unset NOOSPHERE_BACKEND_PATH NOOSPHERE_BACKEND_OVERRIDE_SHA256
  curl -fsSL https://raw.githubusercontent.com/SweetSophia/noosphere/9b22b8684eaeba96f5541baf996b46cd5fd37a72/install.sh -o "$installer"
  curl -fsSL https://raw.githubusercontent.com/SweetSophia/noosphere/9b22b8684eaeba96f5541baf996b46cd5fd37a72/install-openclaw.sh -o "$backend"
  printf '%s  %s\n' 'a972d016ba769acc92e8e10e418290fb380c6ab24d213fb9df747ae07259b65c' "$installer" | sha256sum -c -
  printf '%s  %s\n' '5ae4983533218be86419446b77a3e91574c95efa588637fda142eb84bd0332e4' "$backend" | sha256sum -c -
  NOOSPHERE_VERSION="${NOOSPHERE_VERSION:-1.15.4}" NOOSPHERE_IMAGE="${NOOSPHERE_IMAGE:-ghcr.io/sweetsophia/noosphere:1.15.4}" NOOSPHERE_PLUGIN_SPEC="${NOOSPHERE_PLUGIN_SPEC:-npm:@sweetsophia/openclaw-noosphere-memory@1.15.4}" bash "$installer" --non-interactive --with openclaw
)
```

## Release Tags

Package releases use package-specific tag prefixes so independent packages do
not trigger each other's publish jobs:

- `v-openclaw-1.15.4` publishes `@sweetsophia/noosphere-injected-memory@1.15.4`
  first, then `@sweetsophia/openclaw-noosphere-memory@1.15.4` after exact
  integrity readback
- `v-opencode-1.15.4` publishes `@sweetsophia/opencode-noosphere-memory@1.15.4`
- `v-kilocode-1.15.4` publishes `@sweetsophia/kilocode-noosphere-memory@1.15.4`
- `v-mcp-1.15.4` publishes `@sweetsophia/noosphere-mcp@1.15.4`
- `v-hermes-1.15.4` produces the deterministic Hermes workflow artifact; the
  trusted release publisher attaches that archive and checksum to `v1.15.4`
  after independent readback

New plugin packages should add their own `v-{package}-*` tag prefix in CI before
they are published.
