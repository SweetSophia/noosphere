# Changelog

All notable changes to Noosphere are documented in this file. Dates are in
Europe/Berlin (project maintainer's local time).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.15.7] - 2026-12-21

### Security
- Refresh lockfile-only transitive `semver` dependencies for
  GHSA-rfgr-cjwv-66j6. Development copies move to `7.8.6` and `6.3.2`; Sharp's
  runtime copy moves from `7.8.5` to `7.8.6`. No manifest dependency ranges or
  overrides were introduced.

## [1.15.6] - 2026-12-15

### Security
- Remove leftover angle brackets from author names and uploaded image
  descriptions, including when markup is incomplete. For complete tags,
  ignore angle brackets inside quoted attributes when locating the tag end.
- Escape Markdown punctuation in uploaded image descriptions so a caption
  cannot insert a second image or break the original image link.

### Changed
- Document the five coordinated npm packages and three separately versioned
  dependencies. Verify the exact adapter versions loaded by OpenCode and
  Kilo Code during release checks.

## [1.15.5] - 2026-12-15

This patch carries forward the installer, application and integration fixes
listed under [1.15.4]. The 1.15.4 container image was published, but npm
publication stopped before the first package and no GitHub Release followed.
Users upgrading from 1.15.3 can skip 1.15.4.

### Changed
- Use npm Trusted Publishing for the five coordinated npm packages. Only
  publication jobs request short-lived GitHub credentials. They check each
  verified tarball's identity and SHA-512 before publishing with provenance.

## [1.15.4] - 2026-12-14

Only the container image reached its public registry. The changes below
are included in the coordinated [1.15.5] release.

### Fixed
- Check bootstrap and selected integration credentials against the running
  managed database before starting a guided upgrade. Report revoked credentials
  and missing key-management authority before the installer stops the app.
  Recheck after the image pull and after shutdown. If the check fails during
  shutdown, try to restart the original container before applying any migrations.
- Reject malformed credentials and unusable output paths before stopping
  the app or creating keys. Resolve relative paths from the launch directory.
  Skip unused OpenClaw secrets during fully configured core-only upgrades.
- Resume interrupted PostgreSQL recovery with the saved application settings
  before checking new OpenClaw configuration. Preserve Compose wrappers
  during legacy recovery and accept relative plugin paths when the working
  directory can be verified. If discovery is ambiguous, set an absolute
  plugin directory in Docker's `cliPluginsExtraDirs` and retry.
- Update Next.js to 16.4.6 and refresh application and MCP dependencies.
  Bundle the matching OpenCode and Kilo plugin and SDK pairs in adapter tarballs
  so clean npm installs resolve cross-spawn 7.1.2.
- Reference the bundled OpenClaw helper by its exact release version so
  `npm ls --all` can validate a fresh install outside the source checkout.
- Support explicit OpenClaw capability consent and preserve current host
  hook permissions. Review [conversation access](https://github.com/SweetSophia/noosphere/blob/master/docs/OPENCLAW-OFFICIAL-PLUGIN-SETUP.md#conversation-hook-permissions)
  before using automatic recall. Standalone diagnostics explain unresolved
  gateway credentials without reading the secret provider.
- Preserve the disk-budget diagnostic when the TOML qualification test runner
  exits before writing its first trace entry.

### Changed
- Limit the hybrid worker's Docker logs to three files of about 10 MiB each
  in both Compose files and the guided installer. Existing workers keep their
  current settings until recreated. Follow the
  [log retention procedure](https://github.com/SweetSophia/noosphere/blob/master/docs/HYBRID-RETRIEVAL-ACTIVATION.md#worker-diagnostic-log-retention-separate-from-release-publication)
  to preserve diagnostics before recreation.

## [1.15.3] - 2026-11-13

Coordinated application and integration release. Publication is verified
independently of source merge; production activation remains separate.

### Fixed
- Resolve the TypeScript-ESLint-only minimatch dependency to patched 11.0.8
  for GHSA-g3hv-75wg-m249. Keep unrelated matcher copies unchanged; exercise
  the actual consumer resolution and ordinary project glob APIs in CI.
  This deliberately exceeds the parent's `^10.2.2`; a changed parent range,
  pin, or nested resolution requires re-qualification through the policy gate.
  Root 3.1.5 is outside this advisory's affected `>=7.0.0 <11.0.1` range.
  The lint-only edge requires Node 20 or >=22 (qualified locally on Node 22/24; root CI uses Node 22);
  the root and all five integration lockfile audits report zero vulnerabilities.
- Dependencies: raise the `@sweetsophia/noosphere-mcp` overrides to the patched
  `@hono/node-server` 2.1.8 and `hono` 4.13.18. The previously pinned 2.1.5 and
  4.13.13 fall inside the advisory ranges published for an unhandled `ECONNRESET`
  during a WebSocket upgrade, a backslash request-path bypass, and several
  `hono` routing and middleware escapes, so `npm audit --audit-level=low`
  failed the package check on every branch.
- Coordinated npm publication: the registry readback after publishing a package
  now uses a shared, bounded verifier instead of a fixed 10-poll/30-second
  window. npm serves a freshly published version asynchronously and can need
  minutes to become visible, so the 1.15.2 helper publication was published
  successfully but its readback gave up first, failing the job and skipping the
  dependent OpenClaw publication. A genuine integrity mismatch stays fatal, a
  version that is still propagating is retried within the deadline, and the
  verifier tells the operator to re-run the workflow rather than republish.
  Covered by `scripts/test-npm-publication-integrity.sh` and enforced by the
  package publishing policy check. All five publishers use packed artifacts
  through duplicate-only retry tolerance, verifying local SHA-512 integrity and
  package name/version before any registry write (local artifact failures exit
  40; missing tooling, bounded extraction timeouts, signal-terminated extractions
  and node faults exit 41 with fixed reason codes). A Node status is honoured
  only when it is 40 or 41; other statuses are remapped to tooling failure,
  so Node's reserved codes cannot become publisher verdicts. The private range
  distinguishes "nothing was published" from "published, but readback failed".
  Tag-time policy and publication tests guard every publisher, with receipt-shape
  coverage and lifecycle-output negative controls. Registry/local-tool failures
  are distinct from propagation and fail promptly with safe error codes.
  Publisher-local reasons are `ARCHIVE_UNREADABLE`, `DIGEST_MISMATCH`,
  `MANIFEST_INVALID`, `NAME_MISMATCH`, `VERSION_MISMATCH` (exit 40), and
  `NODE_UNAVAILABLE`, `TOOL_UNAVAILABLE`, `TOOL_TIMEOUT`, `TOOL_TERMINATED`,
  `TOOL_FAILURE`, `SCRIPT_DIR_UNAVAILABLE`, `NPM_UNAVAILABLE` (exit 41).
  `TOOL_TERMINATED` records a child signal without guessing its cause;
  only an explicit timeout error is classified as `TOOL_TIMEOUT`.
- Make hybrid-worker fatal stops diagnosable with classified failure kinds and
  bounded, redacted messages (including AggregateError children), without changing
  existing error codes. Classify configuration failures explicitly in the safe
  fatal handler before creating a pool or writing health state.
- Ship the worker error helper in production images, run its regression suite in
  root CI, and smoke-test worker startup in both native architecture images.

## [1.15.2] - 2026-10-30

Coordinated application and integration release. Artifact publication and production
activation are independently verified through the coordinated release procedure.

### Changed
- Use PostgreSQL English stemming consistently for article documents and strict/
  fallback search queries (#256). Regular forms such as running/runs/run match;
  English stop words are filtered. This deliberately changes search semantics,
  including stop-word-only queries; it is not a multilingual language detector.
  Per-article language remains tracked in #331.
- Keyword and hybrid Redis ranking hints both have a 30-second TTL. For a clean
  semantic cutover, stop/drain all old instances and in-flight writers, then wait
  out that TTL before resuming search traffic. No privileged epoch mutation or
  hybrid feature activation is required by this source change.

### Fixed
- Serialize topic ancestor validation and mutation across REST/admin updates,
  retry transaction conflicts with a bound, and terminate traversal on corrupt cycles.
- Prevent in-use tag deletion from cascading concurrently committed article links
  with a restrictive foreign key; preserve conflict responses in REST/admin paths.
  Requires the new migration through the normal init/migrator deployment path.
- Guided installer: a fresh installation keeps the full-scope bootstrap grant
  it needs to provision integration credentials. The persisted-credential
  lookup ran after the installer had already written its new bootstrap key to
  the runtime file, so every fresh guided install was classified as an
  upgrade, bootstrapped an ADMIN key with empty scopes, and failed with 403
  from `requireGlobalKeyManagement`. The credential the runtime file held is
  now captured before the file is written. An explicitly empty
  `NOOSPHERE_BOOTSTRAP_FULL_ACCESS` export resolves to `false` instead of the
  widest scope, the guided decision is logged with its provenance, and the
  protected `.env` copy of the knob continues to govern Direct Compose only.
- Guided installer: runtime-secret persistence fails closed. A failed render
  or Node rewrite aborts the installation instead of installing an empty or
  partial runtime `.env` over live credentials, because failures inside the
  persistence command substitution no longer rely on errexit. The installer
  test fixture initializes the admin password the runtime file needs, asserts
  that a fresh install actually persists its generated bootstrap key, and
  covers both a failing rewrite and a capture-after-write ordering regression.

### Security
- Harden the route-auth lint guard against truthiness, unary/optional access,
  aliases and role destructuring using an explicit conservative static-role-read
  policy, retaining both line-scoped exceptions and shared permission helpers.

### Tests
- Run the cache, docker-free hybrid-stack and Obsidian-sync suites in CI, and
  include Obsidian sync in the local aggregate test chain. The sync suite now
  uses the native async test runner, so unfinished tests cannot silently pass.

## [1.15.1] - 2026-10-25

Coordinated application and integration release. Artifact publication and production
activation are independently verified through the coordinated release procedure.

### Security
- Raise the MCP direct Zod minimum to `^4.6.7` and refresh its lock for
  GHSA-mrhx-c7xc-m3w5 (oversized constrained-collection memory exhaustion).
  OpenCode/Kilo now select the published maintained SDK revisions
  `1.15.5-noosphere.4` / `7.3.1-noosphere.5`, which declare Zod `4.6.7`.
- Add explicit full-scope provisioning for new dedicated bootstrap ADMIN
  credentials used by guided installers. Direct Compose remains opt-in via
  `NOOSPHERE_BOOTSTRAP_FULL_ACCESS`; existing key scopes, permissions, revocation
  and principal binding are preserved rather than broadened or reset. Conflicting
  credentials fail safely. Per-tool WRITE credentials remain public-only, and
  global key management continues to require ADMIN plus literal `*` scope.
- Switch OpenCode/Kilo to maintained SDK/Effect aliases that explicitly require
  TOML 5.0.1 for GHSA-4qx8-w7c3-pj3p, GHSA-9j65-hcg3-gc64 and GHSA-9qmh-m7c6-f92p,
  with public-registry locks and checks of the exact packed adapters.
  The shared client remains bundled and unpublished. TOML tables now have null
  prototypes and unsafe integers fail; see [qualification and release limits](vendor/toml5-candidate/README.md).
- Pin root DOMPurify to 3.4.17 through an override for
  [GHSA-c6gr-qvv4-5v3f](https://github.com/cure53/DOMPurify/security/advisories/GHSA-c6gr-qvv4-5v3f)
  (XHTML/SMIL attribute guard),
  [GHSA-mrv2-3pqr-j5jr](https://github.com/cure53/DOMPurify/security/advisories/GHSA-mrv2-3pqr-j5jr)
  (IN_PLACE hook handling) and
  [GHSA-cg2g-xh64-v4q7](https://github.com/cure53/DOMPurify/security/advisories/GHSA-cg2g-xh64-v4q7)
  (SAFE_FOR_TEMPLATES shadow-root handling). The upload sanitizer uses the default
  HTML parser and excludes SMIL animation elements; it enables neither IN_PLACE
  hooks nor SAFE_FOR_TEMPLATES. These are defense-in-depth/audit updates for that
  upload path. Review the exact override when updating its requirers: overrides
  can force a version below a future transitive minimum.
- Refresh the MCP `ip-address` lock to 10.7.4 for the IPv6 zone-identifier
  regular-expression denial of service,
  [GHSA-rxp7-6hxx-x8q5](https://github.com/beaugunderson/ip-address/security/advisories/GHSA-rxp7-6hxx-x8q5).
  It arrives through `@modelcontextprotocol/sdk` → `express-rate-limit` for HTTP
  transport support. Noosphere's CLI uses stdio and does not construct that HTTP
  transport; this is an audit-driven dependency repair, not a demonstrated
  reachable exploit. Audit thresholds are unchanged. Existing MCP consumer
  lockfiles may need a dependency refresh to pick up the patched transitive.
- Require ADMIN permission plus explicit full content scope (`*`) for global
  API-key list, metadata, creation, updates (including self-updates) and revocation.
  Scoped ADMIN credentials can no longer mint or upgrade wildcard credentials to
  bypass content-scope boundaries. This intentionally removes key-management
  access from existing ADMIN API keys without `*`; human ADMIN sessions and
  explicitly full-scope ADMIN keys retain access. No keys are auto-expanded.

- Update Next.js and its ESLint configuration to 16.4.2 for the App Router
  Server Actions denial-of-service advisory GHSA-p3m5-59mp-jv5r and to satisfy
  the patched Next.js floor for GHSA-2464-fhr4-w9xw. The existing sharp 0.35.5
  lock already implements the latter advisory's documented image workaround;
  this update does not claim a reproduced exploit or change audit thresholds.
- Refresh the root application's sharp lock to 0.35.5, including its patched
  prebuilt libvips/librsvg dependencies (GHSA-wq5f-xc86-pv6w), and source-map-js
  to 1.2.2 (GHSA-68fv-2mgg-jv7q). Both updates stay within existing dependency
  ranges; unrelated dependency advisories remain tracked separately.
- Add a local private `braces@3.0.3` derivative candidate with fixed parser and
  AST traversal budgets, pinned through an exact vendored archive and override.
  This is not an upstream security release or complete advisory-coverage proof.
  Registry audit does not independently assess the renamed package; the
  standalone regression probe remains explicitly skipped. See
  [candidate provenance and limitations](vendor/README.md).
- Raise the MCP SDK minimum to 1.32.1 and refresh its Hono overrides to
  `hono` 4.13.13 and `@hono/node-server` 2.1.5 to clear the SDK session,
  redirect, validation-memory, bearer-audience and Hono static-path advisories.
  Keep the patched `proxy-addr` 2.0.8 lock and package-root install floor.
  The bundled CLI continues to use stdio; no HTTP transport or authentication
  behavior is changed.
- Article tag attachment now preserves existing shared tag names on slug conflicts;
  authorized global renames remain available through the protected tag endpoint.
- API-key scope forms offer explicit opt-in full access (`*`), preserve existing
  wildcard selections, and correctly label empty scopes as public-article-only.
  No existing key is automatically granted broader access.
- Require explicit full scope (`allowedScopes` containing `"*"`) as well as
  operation permission for existing shared tag/topic updates and deletions.
  Scoped ADMIN keys cannot bypass this boundary; deletions remain ADMIN-only.
  Human-session thresholds are unchanged. Tag creation now accepts WRITE/ADMIN
  API keys; new tag/topic creation does not require full scope
  ([#351](https://github.com/SweetSophia/noosphere/issues/351)).
- Remediate the root application's own dependency advisories. Raise the
  development `happy-dom` dependency to `21.0.4` (semver-major 20.x -> 21.x)
  for [GHSA-834v-8h66-3h79](https://github.com/advisories/GHSA-834v-8h66-3h79),
  pin `katex` to `0.18.2` for
  [GHSA-238p-pmpm-9mq7](https://github.com/advisories/GHSA-238p-pmpm-9mq7),
  and refresh the `fast-uri` and `undici` locks inside their existing ranges
  (3.1.8 -> 3.1.9 and 7.30.0 -> 7.30.1). `mermaid`, `rehype-katex` and
  `micromark-extension-math` inherited the KaTeX advisory through their own
  KaTeX dependency edge, and `remark-math` inherited it through
  `micromark-extension-math`; three narrow `katex` overrides resolve them
  without a major upgrade of any of those packages. Each of those three
  parents declares `katex` as `^0.16.47` (mermaid) or `^0.16.0`
  (rehype-katex, micromark-extension-math), so the override deliberately
  installs 0.18.2 outside that declared range and needs re-qualification
  whenever a parent changes its range or a new `katex` release appears; drop
  the override once a parent accepts 0.18.2 on its own. Both `katex` and
  `happy-dom` are now exact pins and must be bumped manually to receive
  future security fixes, and `@types/katex` stays on the 0.16.x declarations
  its parents require while the runtime is 0.18.2. For this remediation only
  `package.json` and `package-lock.json` change; no application source
  changes. The installed root tree audits 0 vulnerabilities at
  `--audit-level=low`, down from 8 (2 high, 1 moderate, 5 low); that count
  does not cover the vendored `braces` derivative, which registry audit
  cannot assess (see the `braces` entry above and `vendor/README.md`).

### Fixed

- Deliver and verify both immutable installer files in CLI-generated commands and
  installation guides, so the launcher selects the reviewed sibling backend
  rather than its older standalone fallback. Bind OpenClaw's image, application
  and plugin defaults to the same candidate version, and check the actual
  delivery chain in policy and tamper-rejection regression tests.
- Authorize tag creation/renaming and topic updates through the shared permission
  ladder for API keys and human sessions. Tag/topic deletion remains admin-only
  ([#332](https://github.com/SweetSophia/noosphere/issues/332)).

## [1.15.0] - 2026-10-02

Coordinated maintenance release for the application and all integrations.
No database migration or change to hybrid-serving defaults is required.

### Fixed

- **OpenClaw SecretRef initialization ([#345](https://github.com/SweetSophia/noosphere/pull/345))**:
  declare the API-key secret input in top-level `configContracts`, allowing
  OpenClaw to resolve credential references before Noosphere registers its
  tools and auto-recall hook. Runtime credential guards remain unchanged.

### Security

- Update Next.js and its ESLint configuration to 16.3.8, including the
  `next/og` ImageResponse remote-code-execution fix and subsequent security fixes.
- Refresh DOMPurify and brace-expansion locks to patched versions.
- Update the MCP package's Hono override to 4.13.7 and ip-address lock to 10.7.3.

## [1.14.1] - 2026-09-29

Patch release to complete the coordinated 1.14 release after npm publication
was stopped by newly reported dependency advisories. The 1.14.0 application
image was published, but its integration packages and GitHub Release were not;
use 1.14.1 for the complete release once all publication gates pass.

### Security

- Refresh the root and Codex MCP dependency locks to resolve `fast-uri`
  GHSA-qw65-cvwx-89v3 / GHSA-58mr-gqgx-xq4g and `undici`
  GHSA-3wwx-pv8p-q78v. No application or integration behavior changes.

## [1.14.0] - 2026-09-14

Minor release adding explicit wiki publication controls and the revisioned hybrid
retrieval evaluation harness. Hybrid serving defaults and deployment state are
unchanged.

### Added

- **Wiki draft publication and article status controls
  ([#324](https://github.com/SweetSophia/noosphere/pull/324))**: editors and
  administrators can publish a non-published article from its page or select
  `draft`, `reviewed`, or `published` while editing. The wiki now exposes one
  **Admin menu** entry instead of separate keys/settings links.
- **Hybrid shadow-evaluation tooling
  ([#320](https://github.com/SweetSophia/noosphere/pull/320),
  [#326](https://github.com/SweetSophia/noosphere/pull/326),
  [#327](https://github.com/SweetSophia/noosphere/pull/327))**: adds a
  production-path keyword/hybrid comparison harness, private freshness
  evidence, explicit metric denominators, frozen tuning and held-out
  partitions, and deterministic ACCEPT/TUNE/REJECT rules.

### Security

- **Dependency audit remediation ([#329](https://github.com/SweetSophia/noosphere/pull/329))**: override Prisma's pinned transitive
  `deepmerge-ts` `7.1.5` → `8.0.2` and `mysql2` `3.15.3` → `3.24.4`, and
  refresh stale development-tooling locks. Root production and full-tree
  `npm audit` runs now report zero vulnerabilities.

### Validation

- **Revision-2 reference evaluation
  ([#319](https://github.com/SweetSophia/noosphere/issues/319))**: the held-out
  partition returned **ACCEPT** with hybrid Recall@5 `0.426` versus keyword
  `0.389`, nDCG@5 `0.474` versus `0.447`, and MRR@10 `0.525` versus
  `0.500`. No fallback was observed and neither independent no-answer review
  found a relevant result. Raw rankings remain owner-only; this evidence does
  not change serving configuration or authorize deployment.

## [1.13.3] - 2026-09-05

Patch release so first-time installer images no longer seed house project
topics, and so wiki topic delete is discoverable. Also publishes the
installer-runtime hybrid runbook and llama.cpp operator activation merged
since `1.13.2`.

### Fixed

- **Generic bootstrap topics
  ([#322](https://github.com/SweetSophia/noosphere/pull/322))**: default
  Projects children no longer include PK-PRO or IHK Study Trainer. Noosphere
  remains. Wiki home admin entry is **Manage Topics**; admins can delete an
  empty leaf topic from the topic page.

### Added

- **Work-VM Hermes installer hybrid runbook
  ([#321](https://github.com/SweetSophia/noosphere/pull/321))**: operator path
  for installer runtime (`~/.noosphere`) plus llama.cpp hybrid, distinct from
  source-compose activation.
- **Hybrid retrieval operator activation
  ([#318](https://github.com/SweetSophia/noosphere/pull/318))**: llama.cpp-only
  source-compose how-to and stack script. Do not use Ollama.

### Security

- **Kilo and Opencode lockfiles**: bump transitive `toml` `4.1.1` → `4.3.0` so
  `npm audit` no longer fails those plugin package-check jobs (GHSA-82x6-q7mm-w9cf,
  GHSA-v5mp-jgw5-2x6j).

## [1.13.2] - 2026-09-02

Patch release publishing the Codex MCP integration and the security and recall
hardening merged since `1.13.1`.

### Added

- **Codex CLI integration through `@sweetsophia/noosphere-mcp`
  ([#313](https://github.com/SweetSophia/noosphere/pull/313))**: ships a bounded
  stdio MCP server with five Noosphere tools, a guided Codex installer, a
  packaged memory skill, environment-name-only credential forwarding, and
  ownership-safe rollback.

### Security

- **OpenClaw credential-origin binding
  ([#312](https://github.com/SweetSophia/noosphere/pull/312))**: requires a
  protected exact HTTPS origin pin for remote endpoints, rejects malformed or
  internal destinations, and prevents authenticated redirect following.
- **Host-owned OpenClaw SecretRef resolution
  ([#301](https://github.com/SweetSophia/noosphere/pull/301))**: removes
  plugin-side secret-file and JSON-pointer reads and rejects unresolved secret
  references before fallback.
- **Dependency and parser hardening
  ([#293](https://github.com/SweetSophia/noosphere/pull/293),
  [#294](https://github.com/SweetSophia/noosphere/pull/294))**: updates
  NextAuth, Next.js, js-yaml, Prisma, Sharp, PostCSS, and related locked
  dependencies, with malformed-token, bounded-YAML, and image-runtime
  regressions.

### Fixed

- **Bounded MCP recall
  ([#314](https://github.com/SweetSophia/noosphere/pull/314))**: forces
  `recall_memory` into API `auto` mode, prevents caller-controlled serialization
  hooks and provider mutation from replacing the request contract, documents
  the bounded behavior, and includes the MCP package in the coordinated release
  and Docker tag-exclusion policies.
- **Guided installer rerun preservation floor**: captures the exact live article
  count before existing-install schema/bootstrap work and verifies that the
  post-run count does not regress, while permitting a legitimate zero-article
  fresh install to be rerun immediately.

## [1.13.1] - 2026-08-30

Patch release restoring cross-environment reproducibility for the coordinated
Hermes and six-file installer artifacts. The `1.13.0` coordination was stopped
after its application tag/image publication when independent readback found that
checkout directory modes changed the Hermes archive and rewritten launcher.
No `1.13.0` npm packages or GitHub Release assets were published, and its public
tag/image remain immutable.

### Fixed

- Canonicalize staged bundle permissions to `0644` for regular files and `0755`
  for executable files/directories before archiving.
- Require complete six-file package equality when source directory modes are
  `0755`, `0775`, and `0700`, covering common ambient umask outcomes.

## [1.13.0] - 2026-08-29

Minor release adding the beginner-oriented, checksum-pinned installer and its
coordinated six-file release bundle. The guided flow keeps the stateful
OpenClaw controller authoritative, distinguishes fresh/existing/resume plans,
and optionally configures OpenClaw, Hermes, OpenCode, and Kilo with separate
persisted WRITE keys. Credential handling now rejects READ/ADMIN substitutions,
non-local bootstrap destinations, symlinked configuration targets, and secret
inheritance by host integration processes.

## [1.12.0] - 2026-08-29

Minor release adding the default-off automatic-memory Phase A foundation,
optional hybrid pgvector/RRF retrieval, coordinated 1.12.0 integrations for
OpenClaw, its shared injected-memory helper, Hermes Agent, Opencode, and Kilo
Code, and interruption-safe database image transitions. The application API
remains backward compatible. Prisma migrations add the Phase A persistence
schema; hybrid retrieval remains opt-in, and keyword-only retrieval remains the
default until separately activated.

### Added

- **Automatic-memory Phase A foundation
  ([#281](https://github.com/SweetSophia/noosphere/pull/281),
  [#282](https://github.com/SweetSophia/noosphere/pull/282))**: adds encrypted
  capture persistence, principals, lifecycle jobs, revocation/tombstone and
  privacy-review APIs, maintenance ownership, and clean-miss capture guidance.
  Automatic extraction and promotion remain disabled pending later phases.
- **Optional exact hybrid retrieval
  ([#287](https://github.com/SweetSophia/noosphere/pull/287),
  [#288](https://github.com/SweetSophia/noosphere/pull/288),
  [#289](https://github.com/SweetSophia/noosphere/pull/289))**: adds staged
  pgvector storage, an embedding provider/worker, deterministic backfill and
  validation, authorization-safe scoped SQL, reciprocal-rank fusion, and
  rollback-to-keyword-only tooling.
- **Coordinated Hermes release artifact**: the Hermes `MemoryProvider` now ships
  as a deterministic, checksum-verified GitHub release bundle alongside the
  four provenance-enabled npm packages.
- **Native application images for AMD64 and ARM64**: the main GHCR image now
  publishes a multi-platform index for `linux/amd64` and `linux/arm64`.

### Changed

- **Pinned PostgreSQL 16 + pgvector image and rehearsed volume upgrades
  ([#284](https://github.com/SweetSophia/noosphere/pull/284),
  [#285](https://github.com/SweetSophia/noosphere/pull/285))**: the production
  database candidate is built and smoke-tested per architecture, assembled only
  from tested digests, and validated for schema/data integrity before promotion.
- **All existing-volume upgrades use the durable execution controller
  ([#286](https://github.com/SweetSophia/noosphere/pull/286),
  [#300](https://github.com/SweetSophia/noosphere/pull/300),
  [#305](https://github.com/SweetSophia/noosphere/pull/305),
  [#306](https://github.com/SweetSophia/noosphere/pull/306),
  [#307](https://github.com/SweetSophia/noosphere/pull/307))**: the installer
  now owns lock transfer, immutable helper verification, backup/restore proof,
  rollback rehearsal, writer-stop evidence, systemd recovery, app activation,
  and final closure verification. A proven absent application container is
  handled without confusing a same-named image for container evidence.
- **Version-bound public integration commands**: OpenClaw setup/upgrade output
  and release documentation retain the checksum-pinned installer while
  defaulting both the deployed application image and OpenClaw plugin package to
  1.12.0. Persisted older image pins no longer defeat a release upgrade;
  operators can still override `NOOSPHERE_VERSION`, `NOOSPHERE_IMAGE`, or
  `NOOSPHERE_PLUGIN_SPEC` explicitly.

### Security

- The transition controller fails closed on ambiguous Docker/container state,
  inconsistent writer-stop evidence, unbound Compose/engine identity, unsafe
  evidence paths, supervisor property mismatches, and interrupted closure.
- Capture and key-management changes preserve scoped authorization, encrypted
  sensitive capture content, revocation semantics, and bounded request bodies.

### Fixed

- **Keep memory-capture guidance available on clean auto-recall misses
  ([#281](https://github.com/SweetSophia/noosphere/pull/281))** while provider
  and malformed-response failures continue to fail open.
- **Broaden retryable provider transport failures
  ([#291](https://github.com/SweetSophia/noosphere/pull/291))** without retrying
  permanent authentication or validation errors.
- **Make transition evidence and digest comparison durable and portable
  ([#292](https://github.com/SweetSophia/noosphere/pull/292),
  [#295](https://github.com/SweetSophia/noosphere/pull/295),
  [#296](https://github.com/SweetSophia/noosphere/pull/296),
  [#299](https://github.com/SweetSophia/noosphere/pull/299))** across non-root
  app reads, legacy recovery, OID ordering differences, and schema round trips.

## [1.11.0] - 2026-07-12

Minor release adding rich math and diagram rendering while hardening memory
recall, rate limiting, bootstrap secret handling, and markdown rendering. There
are no database schema changes or intentional API breaking changes.

### Added

- **KaTeX math and Mermaid diagrams in wiki Markdown
  ([#275](https://github.com/SweetSophia/noosphere/pull/275))**: article
  rendering now supports inline and display math plus fenced Mermaid diagrams.
  Mermaid output is rendered client-side with Mermaid's strict security mode.

### Changed

- **Rate limiter fails degraded under Redis outage ([#276](https://github.com/SweetSophia/noosphere/pull/276))**: all rate-limited
  routes now return 429 once the in-process per-worker cap is hit during a
  Redis outage, replacing the previous fail-open behavior. The fallback
  limiter is per-process, so the effective cluster-wide ceiling during an
  outage is `maxRequests × worker_count` per `windowMs`. Per-route defaults
  and Redis behavior are unchanged; the change applies only when the Redis
  health check or eval round-trip fails. Operators relying on fail-open
  behavior during Redis maintenance windows should plan a Redis-aware deploy
  strategy.
- The local guard now runs ahead of every Redis call (warm-fallback-leading-
  guard); under heavy single-worker skew the local cap may deny requests that
  Redis would globally allow.
- **Rate-limit reliability follow-up
  ([#277](https://github.com/SweetSophia/noosphere/pull/277))**: Redis scripts
  now use `EVALSHA` with a safe `NOSCRIPT` fallback, Redis calls have a bounded
  1.5-second timeout, oversized forwarded identifiers are bounded and collapsed
  to a shared invalid bucket before hashing, and 429 responses provide
  consistent `Retry-After` guidance. A timed-out Redis client enters a five-
  second reconnect cooldown; rate limiting uses the per-process fallback during
  that interval.

### Security

- **Keep generated bootstrap secrets out of logs
  ([#238](https://github.com/SweetSophia/noosphere/pull/238))**: permission and
  validation failures retain actionable context without printing raw generated
  credentials to container logs. Generated credentials are written with mode
  `0600` inside an approved private directory, staged before the bootstrap
  transaction commits, and atomically published afterward. Failed or interrupted
  publication preserves a `.pending` recovery file and blocks overwrite on
  retry. The default path is ephemeral with the init container; set
  `NOOSPHERE_BOOTSTRAP_SECRETS_FILE` to the documented
  `/app/uploads/bootstrap-secrets/` path when generated credentials must persist.

### Fixed

- **Keep automatic recall payloads bounded
  ([#278](https://github.com/SweetSophia/noosphere/pull/278))**: auto mode no
  longer returns the conflict-analysis payload, which could duplicate full
  article bodies and exceed OpenClaw's response-size limit. Inspection mode
  remains unchanged.
- **Clarify empty topic states and use generated Prisma path types
  ([#239](https://github.com/SweetSophia/noosphere/pull/239))**: topic pages
  distinguish empty leaves from empty branches and no longer depend on a
  hand-maintained path type.
- **Improve light-theme Markdown contrast
  ([#274](https://github.com/SweetSophia/noosphere/pull/274))**: code blocks,
  tables, block quotes, and inline code remain legible in light mode.

### Tests

- Added auth proxy rate-limit coverage
  ([#236](https://github.com/SweetSophia/noosphere/pull/236)) and article PATCH
  rate/body-limit integration coverage
  ([#237](https://github.com/SweetSophia/noosphere/pull/237)); the security
  suite is now part of CI.
- Centralized the existing Markdown sanitization configuration and added
  server-rendered regression coverage for unsafe links and raw HTML
  ([#274](https://github.com/SweetSophia/noosphere/pull/274)).

## [1.10.3] - 2026-06-30

Patch release for concurrent agent recall reliability. No breaking changes and
no database schema changes.

### Fixed

- **Raise the read-only memory recall rate limit for concurrent CLI use**:
  `POST /api/memory/recall` now defaults to 120 requests per minute per client
  IP instead of 10, preventing legitimate prompt-time auto-recall bursts from
  several local coding CLIs from exhausting one shared bucket.
- Added `NOOSPHERE_MEMORY_RECALL_RATE_LIMIT_PER_MINUTE` so operators can tune
  the recall-only limit without weakening auth or write-route throttles.
- Added regression coverage for the default limit, valid environment override,
  and malformed override fallback behavior.

## [1.10.2] - 2026-06-24

Patch release focused on injected-memory persistence hardening and release
pipeline cleanup. No breaking changes.

### Security

- Added the persistence-layer injected-memory sanitizer guard so direct
  `article.create`, `article.update`, `article.upsert`, and article revision
  writes strip transient recall blocks before durable storage.
- Hardened article create/update, answer, ingest, import, markdown-sync import,
  and non-API wiki-action write paths so injected recall context cannot be
  accidentally persisted as article content.

### Fixed

- Restored the strict API CI gate after cleaning up the sync-conflict-review
  mock issue.
- Refreshed dependency lockfiles within existing semver ranges.

## [1.10.1] - 2026-06-14

Patch release bundling four bug fixes and security patches merged since
v1.10.0 (2026-06-10). No breaking changes, no new features, no DB schema
changes.

### Security

- **Bound legacy JSON request bodies (DoS amplification, issue #192)**
  ([#196](https://github.com/SweetSophia/noosphere/pull/196)): 14 legacy
  JSON write routes called `await request.json()` with no body-size or
  nesting-depth limit, allowing an unauthenticated client to pin
  arbitrary memory by streaming a deeply-nested or oversized payload
  into `JSON.parse`. Replaced with three shared helpers in
  `src/lib/api/body.ts`:
  - `readBoundedJsonBody(request, maxBytes)` — streaming reader that
    enforces a per-route byte cap via the `Content-Length` header and
    the chunked stream (rejects oversized chunks before accumulating).
  - `safeJsonParse(raw)` + `assertJsonDepth` — a streaming
    nesting-depth scanner capped at 20 levels. `assertJsonDepth`
    clamps unmatched closing delimiters at zero so a leading `}}}}`
    payload cannot offset the counter and bypass the guard. Malformed
    JSON still surfaces through the normal `JSON.parse` 400.
  - `readBoundedJsonObject(request, maxBytes)` — rejects `null`,
    arrays, and primitive JSON with 400 before any route destructures
    the body, closing the `Cannot destructure property 'x' of 'body'
    as it is null` 500 path that affected `PATCH /api/keys/:id`.
  Per-route `*_JSON_BODY_MAX_BYTES` constants preserve each endpoint's
  existing content contract (e.g. `/api/answer` keeps the ~1 MiB
  ceiling it already validated against, `/api/lint` returns 200 only
  when the body is empty, 400 for malformed JSON, 413 for
  size/depth). `getJsonBodyError(error)` centralizes the 413 vs 400
  mapping for `RequestBodyTooLargeError` and `JsonDepthExceededError`
  so the public response is stable across routes. The same depth
  guard is now applied to the three sync routes (`/api/sync/import-apply`,
  `/api/sync/import-scan`, `/api/sync/conflict-preferences`) and
  `memory/settings` was simplified to use `readBoundedJsonObject`
  directly. Coverage: unit tests in `body.test.ts`, static tests in
  `bounded-json-routes.test.ts` (asserting every legacy JSON route
  uses the bounded reader and the three sync routes use
  `safeJsonParse`), and an authenticated integration test in
  `bounded-json-routes.integration.test.ts` covering empty-body 200,
  malformed 400, oversized 413, deeply-nested 413, and null-body 400
  against `PATCH /api/keys/:id`.
- **Bump `tsx` 4.21.0 → 4.22.4 and `esbuild` 0.27.7 → 0.28.1 across
  all workspaces** ([#190](https://github.com/SweetSophia/noosphere/pull/190)):
  `esbuild` 0.28.1 is the first patched release for
  [GHSA-g7r7-m6w7-qqqr](https://github.com/advisories/GHSA-g7r7-m6w7-qqqr).
  `tsx` 4.22.4 picks up the dependency's own security bump. No
  functional changes; build is reproducible via `npm ci`.

### Fixed

- **Bound topic tree queries (issue #144)**
  ([#195](https://github.com/SweetSophia/noosphere/pull/195)):
  `GET /api/topics` previously issued an unbounded recursive
  topic-tree query, so a database with thousands of topics would
  return an unbounded response. Added a 500-topic contract with a
  501-row sentinel read, an explicit
  `409 TOPIC_TREE_LIMIT_EXCEEDED` response, scope-aware bounded
  ancestor loading, and a POST creation guard at the global ceiling
  so the same client cannot create the topics that overflow the read
  path. Route-level coverage for normal, scoped-hidden, overflow, and
  blocked-create behavior is included.

### Refactored

- **Consolidate PATCH restricted-tags validation into a shared helper**
  ([#191](https://github.com/SweetSophia/noosphere/pull/191)): the
  restrictedTags permission and same-set merge logic was duplicated
  between POST and PATCH article handlers. Both routes now route
  through `applyRestrictedTagsUpdate`, eliminating the drift surface
  for the issue #136 access-control contract.

## [1.10.0] - 2026-06-10

### Changed

- **License: MIT → Apache 2.0.** All source code in this repository and in the
  four plugins (`openclaw-noosphere-memory`, `opencode-noosphere-memory`,
  `hermes-noosphere-memory`, `kilocode-noosphere-memory`) is now licensed under
  the Apache License, Version 2.0. The license was previously MIT. See
  [LICENSE](LICENSE) and [NOTICE](NOTICE).
  - Practical effects:
    - **Attribution** must now follow the NOTICE file format (e.g. a
      "Powered by Noosphere" link in any hosted UI footer) — Apache 2.0
      Section 4(d) requires the NOTICE content to be reproduced in Derivative
      Works.
    - **Modifications** to source files must be marked (Section 4(b)).
    - **Trademark**: forks must use a name distinct from "Noosphere" to avoid
      implying endorsement (Section 6).
    - **Patent grant**: contributors grant patent rights to users, with a
      defensive termination clause if patent litigation is initiated (Section 3).
  - This change applies **from this commit forward**. Code previously
    distributed under MIT (any commit on or before `f5e0b51` / v1.9.1) remains
    MIT-licensed under those terms.

### Fixed

- **Schema drift on `Article.restrictedTags`** ([#143](https://github.com/SweetSophia/noosphere/issues/143),
  [#185](https://github.com/SweetSophia/noosphere/pull/185)): the live database
  had a GIN index hand-rolled into the original `20260514220000_add_restricted_tags_scope`
  migration, but `prisma/schema.prisma` never declared it. As a result,
  `prisma migrate diff` was actively trying to drop the index. The schema now
  declares `@@index([restrictedTags(ops: ArrayOps)], type: Gin, name: "Article_restrictedTags_idx")`,
  matching the live index. No DB change required.

### Added

- **`NOTICE` file** with structured attribution requirements and a note
  clarifying that the Apache 2.0 license covers the source code only, not
  wiki article content (which is a separate decision left to the operator).
- **Search cache invalidation versioning tests** ([#184](https://github.com/SweetSophia/noosphere/pull/184)):
  cover the cache version bump behavior so future changes don't silently
  serve stale results.

## [1.9.1] - 2026-06-06

### Security

- **Import route validates that the caller can assign `restrictedTags`**
  ([#136](https://github.com/SweetSophia/noosphere/issues/136),
  [#181](https://github.com/SweetSophia/noosphere/pull/181)): a scoped WRITE
  API key can no longer create or update an article with a `restrictedTag`
  scope it does not hold. New helper `resolveImportRestrictedTags` enforces
  the same semantics as the create path, with the added nuance that omission
  preserves the existing restricted tag set on updates rather than clearing
  it.

### Build

- Mark sync vault filesystem access as runtime-only ([#180](https://github.com/SweetSophia/noosphere/pull/180)):
  prevents `next build` from attempting to read the user's local Obsidian
  vault during the static build pass.

## [1.9.0] - 2026-05-30

- No detailed changelog entry was kept prior to this version. Notable changes
  in the 1.9.0 series included the obsidian-sync revamp, the promotion and
  backfill pipeline, and the memory provider refactor. Refer to the commit
  history (`git log v1.8.0..v1.9.0`) for the full set of changes.

[Unreleased]: https://github.com/SweetSophia/noosphere/compare/v1.15.7...HEAD
[1.15.7]: https://github.com/SweetSophia/noosphere/compare/v1.15.6...v1.15.7
[1.15.6]: https://github.com/SweetSophia/noosphere/compare/v1.15.5...v1.15.6
[1.15.5]: https://github.com/SweetSophia/noosphere/compare/v1.15.4...v1.15.5
[1.15.4]: https://github.com/SweetSophia/noosphere/compare/v1.15.3...v1.15.4
[1.15.3]: https://github.com/SweetSophia/noosphere/compare/v1.15.2...v1.15.3
[1.15.2]: https://github.com/SweetSophia/noosphere/compare/v1.15.1...v1.15.2
[1.15.1]: https://github.com/SweetSophia/noosphere/compare/v1.15.0...v1.15.1
[1.15.0]: https://github.com/SweetSophia/noosphere/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/SweetSophia/noosphere/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/SweetSophia/noosphere/compare/v1.13.3...v1.14.0
[1.13.3]: https://github.com/SweetSophia/noosphere/compare/v1.13.2...v1.13.3
[1.13.2]: https://github.com/SweetSophia/noosphere/compare/v1.13.1...v1.13.2
[1.13.1]: https://github.com/SweetSophia/noosphere/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/SweetSophia/noosphere/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/SweetSophia/noosphere/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/SweetSophia/noosphere/compare/v1.10.3...v1.11.0
[1.10.3]: https://github.com/SweetSophia/noosphere/compare/v1.10.2...v1.10.3
[1.10.2]: https://github.com/SweetSophia/noosphere/compare/v1.10.1...v1.10.2
[1.10.1]: https://github.com/SweetSophia/noosphere/compare/v1.10.0...v1.10.1
[1.10.0]: https://github.com/SweetSophia/noosphere/compare/v1.9.1...v1.10.0
[1.9.1]: https://github.com/SweetSophia/noosphere/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/SweetSophia/noosphere/compare/v1.8.0...v1.9.0
