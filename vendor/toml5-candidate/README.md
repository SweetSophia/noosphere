# TOML 5 dependency repair and reproducible qualification

This directory preserves the dependency-path repair qualified against the source
at commit `412e132aa2ee380d16b74344c18c462974bb1337` (PR #362).
The four maintained dependency archives are now public and match their approved
hashes. The OpenCode and Kilo Code adapters use the maintained aliases and
lockfiles generated against the public npm registry. See the [original
publication record](RELEASE.md) and the [npm package guide](../../docs/NPM-PACKAGES.md)
for the current integrations and fork descriptions.

## Active dependency path

### Adapter packaging for cross-spawn (2026-12-12)

The host SDKs pin cross-spawn 7.0.6. Source installs override only that edge.
For release builds, use `pack-adapter.mjs` as in the npm workflow. Plain
`npm pack` in the adapter directory is only a build check.

The packer stages the locked plugin and its matching SDK together with the
private client. It copies their compiled files, includes the MIT notices and
marks the staged SDK private with a direct dependency on cross-spawn 7.1.2.
Keeping the plugin next to the SDK prevents npm from installing a second
upstream SDK for a hoisted plugin. The adapter declares Zod, Effect and
cross-spawn directly so the first consumer lock includes all external packages
needed for `npm ci`. The shipped manifest contains no overrides or local paths.

`public-consumers.mjs` checks the installed files and lock after a fresh
install and reinstall. It verifies the SDK's own cross-spawn resolution, checks
the public adapter types against the bundled plugin declarations, and runs the
existing runtime checks and low-threshold audit. The historical TOML proposal
keeps its original packaging. The [1.15.5 release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.5)
delivers the bundled plugin and SDK pairs.

### Zod dependency pins (2026-10-24)

The active adapter manifests select the Zod-patched SDK
revisions published on 2026-10-24:

- OpenCode adapter: `@opencode-ai/plugin` aliases
  `@sweetsophia/noosphere-opencode-plugin@1.15.5-noosphere.4`, whose `effect`
  dependency aliases `@sweetsophia/noosphere-effect@4.0.0-beta.65-noosphere.3`.
- Kilo adapter: `@kilocode/plugin` aliases
  `@sweetsophia/noosphere-kilocode-plugin@7.3.1-noosphere.5`, whose `effect`
  dependency aliases `@sweetsophia/noosphere-effect@4.0.0-beta.57-noosphere.4`.
- Both current SDK revisions declare `zod: 4.6.7`, and the packed adapter
  bundles the shared client at the coordinated release version.

### Published 2026-10-23 repair (historical)

The pins below are the four-archive repair published on 2026-10-23. They remain
the approved archive identities recorded in [RELEASE.md](RELEASE.md) and are not
rewritten here.

- OpenCode adapter: `@opencode-ai/plugin` aliases
  `@sweetsophia/noosphere-opencode-plugin@1.15.5-noosphere.3`, whose `effect`
  dependency aliases `@sweetsophia/noosphere-effect@4.0.0-beta.65-noosphere.3`.
- Kilo adapter: `@kilocode/plugin` aliases
  `@sweetsophia/noosphere-kilocode-plugin@7.3.1-noosphere.4`, whose `effect`
  dependency aliases `@sweetsophia/noosphere-effect@4.0.0-beta.57-noosphere.4`.
- Both maintained Effect artifacts explicitly depend on `toml: 5.0.1`.
- The packed adapter's bundled shared client edge uses exact version `1.15.0`.
  Source builds retain the local `file:` dependency; `pack-adapter.mjs` normalizes
  only an isolated staging manifest. The private client stays unpublished and no
  consumer override is required.

These scoped names/versions were originally qualified as unpublished fixtures.
The approved dependency archive identities and current publication procedure are
in [RELEASE.md](RELEASE.md); a registry placeholder is not proof that the approved
version is installable. Publishing dependency-local npm overrides alone was rejected:
npm ignores them for consumers. A bundled-subtree prototype also failed a clean
install and was rejected rather than bypassing that gate.

## Included material

- `patches/`: exact reviewed upstream-to-maintained-fork textual changes.
  Apply each patch with `git apply` from an unpacked upstream package root.
- `adapter-proposals/`: reviewed proposed manifests and adapter tests. The JSON
  manifests have the `.json.proposed` suffix to prevent accidental discovery as
  executable package roots. These describe packed artifacts, not manifests to
  copy verbatim into source builds: the client version is not on the registry.
- `consumer-fixtures/`: the actual installed-consumer runtime/type fixture bytes
  used in qualification, plus explicit numeric and object-prototype boundary
  cases. They require the assembled, installed candidate graph.
- `qualify.mjs`: reconstructs all four forks from hash-verified public upstream
  archives, verifies every patched/repacked member, and runs fresh downstream
  install/reinstall, dependency-tree, audit, runtime and strict type checks.
- `qualify-active.mjs`: snapshots the current client/adapters with their locks,
  builds/tests/audits them, checks unchanged emitted bytes, then packs and qualifies
  fresh public-registry consumers. It never replaces active manifests with the
  historical proposals.
- `pack-adapter.mjs`: packs an already-built source adapter through isolated
  staging. It preserves source manifests and includes the private client's actual
  npm package contents. See the active packaging rules above for the host SDKs.
- `host-probe.mjs`: probes tool registration and JSON-schema conversion through
  an actual host server. Run only inside the isolated container described below.
- `public-consumers.mjs`: installs the active adapters' exact tarballs into fresh
  consumers using only public npm dependencies, then requires clean reinstalls,
  complete dependency trees, low-threshold audits, runtime and strict type checks.
- `publish-dependencies.mjs` and `release-artifacts.json`: the manually triggered
  GitHub publication path for the four approved dependency archives, with exact
  hash checks and public-registry verification. `submitted-artifacts.json` records
  earlier accepted uploads so a retry does not re-upload pending versions.
- `provenance.json`: original and inspected fixture artifact SHA-256 hashes,
  exact changed members and patched-file hashes. The original artifact hashes
  identify the inspected historical archives; arbitrary repacking is not claimed
  to reproduce identical archive bytes.

Obtain original archives from the public npm registry and verify their hashes
before applying patches. All upstream runtime and license files remain unchanged.
The only non-manifest fork change is a Kilo Effect beta.57 declaration correction:
its JavaScript/TypeScript source already exports `SchemaErrorTypeId`; its generated
`.d.ts` omitted that declaration. The patch adds the literal declaration and one
empty source-map line segment. No runtime implementation is changed.

## Recorded qualification, not hosted CI claims

### Repeatable Node 22 qualification (2026-10-23)

Run from a checkout with Node 22 or newer, npm, Git and tar available:

```sh
node vendor/toml5-candidate/qualify.mjs /absolute/path/to/a-new-output-directory
```

The output directory must not exist. The harness uses only a temporary loopback
registry for the unpublished candidate packages; other dependencies retain public
npm registry URLs. It never publishes or edits shipping manifests/locks. Generated
fixture locks contain loopback URLs and must never become production locks.
The registry deliberately does not serve the private client. Builders use its
local source edge; consumers must get it from the adapter's bundled contents.
An unnormalized `file:` edge can install successfully yet fail `npm ls` downstream;
both clean reinstall and full-tree checks are required after staging normalization.
The four fork archives retain the recorded patched member bytes; repacked archive
digests are recorded separately in `qualification.json`, not substituted into the
historical provenance. Every subprocess runs on the invoking Node version.

The reconstructed candidate passed on Node **22.23.4**: 14 original consumer
runtime cases, 10 additional boundary cases, two strict TypeScript consumers and
11 adapter cases. Clean consumer reinstall and complete dependency-tree checks
passed. The boundary cases establish that safe integers remain exact Numbers,
unsafe integers fail explicitly through Effect, prototype-shaped keys remain own
data, and nested null-prototype tables decode through Effect schemas. They do not
establish arbitrary TOML compatibility or add a `bigint` opt-in.

The original command above is a historical replay, not a qualification of the
current release. Its proposed manifests pin the old client/SDKs, and its old Zod
graph is not audit-clean. Run that full replay from its matching historical source
checkout; do not rewrite approval records or weaken current fixtures to make it
pass in a newer checkout.

The `Qualify TOML dependency repair` workflow now separates two mandatory proofs
on Node 22 and 24:

```sh
# Exact historical archive/member/provenance proof with the reviewed npm 12.1.0:
node vendor/toml5-candidate/qualify.mjs /absolute/new/history-output --reconstruct-only
# Current manifests/locks, bundled current client, and full active consumer gates:
node vendor/toml5-candidate/qualify-active.mjs /absolute/new/active-output
```

The first command compares all four reconstructed archive hashes and integrities
with the unchanged `release-artifacts.json`; its `reconstruction.json` explicitly
does not claim historical consumer qualification. The second keeps install,
reinstall, full-tree, low-threshold audit, runtime and strict TypeScript checks on
the actual shipping dependency graph. Audit failures still fail the job; no
finding is ignored or allowlisted. The original default qualifier and manual
publication command remain unchanged and do not gain a reconstruction-only bypass.

Local resource limits are part of qualification, not optional operator cleanup:
start only with 10 GiB free reserve plus a conservative 2 GiB stage budget on the
output filesystem. Linux process-group ownership (`/proc` is required) monitors
that reserve and stops the complete disposable writer group on breach, timeout,
ordinary command completion or interruption. SIGINT/SIGTERM stop and quiesce
writers before cleanup and lock release; no interrupted run gets a success
receipt. Uncatchable owner death (SIGKILL or a machine crash) cannot execute JS
cleanup: inspect and terminate any surviving writer before removing its stale
lock; use an external supervisor if parent-death containment is required.
A shared per-user install lock
rejects simultaneous active qualifiers; run Node 22 and 24 serially. If an abrupt
termination leaves a lock, inspect its owner before removing it—never delete a
live qualifier's lock. On success or failure the active runner removes generated
installs, download caches and packer staging while retaining source, manifests,
locks, logs, archive hashes and qualification receipts. Historical reconstruction
releases each pair of unpacked source/repacked directories once its hashes pass.
That is not an automatic-cleanup guarantee for the full historical replay: its
failed source proof and legacy builder/consumer trees require stage-end cleanup;
never count that legacy path as the current self-cleaning qualification.
Do not retain installed dependency trees indefinitely as review evidence; recreate
one installation on demand and remove it at the end of that stage.

The workflow also checks application lint/types, with the consumer fixture
directory excluded from the application's root TypeScript compilation. Consumer
types are checked separately with `strict` and `skipLibCheck=false` after actual
installation. A successful workflow qualifies the local graph, not publication.

### Historical public-registry checks (2026-10-23)

The four published dependency archives were downloaded from npm and verified
against both approved digests and their declared dependency edges. Node 22.23.4
clean source installs, typechecks, builds and 11 adapter tests pass. The regenerated
locks also refresh compatible Effect transitives within their declared ranges.
Committed adapter runtime output remains unchanged.

The `1.15.0` adapter tarballs produced by `pack-adapter.mjs` passed fresh public
consumer install/reinstall, full dependency-tree validation, `audit --audit-level=low`,
24 runtime cases and two strict TypeScript consumers. Every installed TOML in these
consumer trees is 5.0.1. The private client is bundled; no loopback registry,
consumer override, builder sibling directory or preseeded `node_modules` is used.

`public-consumers.mjs /absolute/archive-directory /absolute/new/output` repeats
these installed-consumer checks. The TOML workflow runs them on Node 22 and 24.
The normal integration workflow now runs them for packed OpenCode/Kilo artifacts,
including the exact archive used by each publishing job. No publishing token is
available to these qualification steps.

### Actual host loading (2026-10-23)

OpenCode **1.18.34** and Kilo **7.3.44** each loaded the installed candidate through
their real plugin loader, registered all four Noosphere tools, and serialized the
save tool's `restrictedTags` schema correctly. Tests used disposable Docker with
`--network none`, a read-only filesystem and candidate/binary mounts, and temporary
home/config/data paths. No session, prompt or model request was made.

`host-probe.mjs` expects the compiled host binary at `/usr/local/bin/opencode` or
`/usr/local/bin/kilo`, and an installed consumer mounted at `/fixture`. Invoke it
**inside** the disposable container with, for example:

```sh
node /probe.mjs opencode /fixture/node_modules/@sweetsophia/opencode-noosphere-memory
```

An outer invocation must provide only the binary, probe and installed consumer,
never a host home or configuration directory:

```sh
docker run --rm --network none --read-only --tmpfs /tmp --tmpfs /root \
  --mount type=bind,src=/absolute/opencode-binary,dst=/usr/local/bin/opencode,readonly \
  --mount type=bind,src=/absolute/host-probe.mjs,dst=/probe.mjs,readonly \
  --mount type=bind,src=/absolute/installed-consumer,dst=/fixture,readonly \
  node:22-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d \
  node /probe.mjs opencode /fixture/node_modules/@sweetsophia/opencode-noosphere-memory
```

The tested image was `node:22-bookworm-slim` at digest
`sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d`.
Both hosts attempt a separate global-config SDK install; offline npm settings make
that unavailable bootstrap fail promptly, with an expected warning, while the
preinstalled candidate loads. Kilo also has a baseline semantic-search warning.
The hosts embed their own runtime: these checks complement the separate Node 22
execution tests. File-URI loading alone does not qualify host-managed npm installation,
its engine gate, or public-registry delivery. Never run a host's `--help` outside
isolation as a harmless probe: Kilo can execute startup database migrations first.

### Actual host-managed tarball installation (2026-10-23)

Both pinned hosts also pass their real npm installation path with the active
adapter archives. The configuration uses a named file specification such as
`@sweetsophia/opencode-noosphere-memory@file:/artifacts/adapter.tgz`, rather than
a direct file-URI import. This reaches the hosts' npm compatibility check and
Arborist installation into empty host state. Each host-installed adapter resolves
its maintained SDK and Effect fork to TOML 5.0.1, registers exactly the four
Noosphere tools, and exposes the expected `restrictedTags` schema.

Repeat in the same network-none, read-only disposable container, mounting only
the binary, probe, adapter tarball and public-consumer npm cache. Copy that cache
from a read-only `/seed-cache` mount to writable tmpfs `/tmp/npm-cache`, then run:

```sh
node /probe.mjs opencode /artifacts/adapter.tgz npm-tarball /tmp/npm-cache
```

Use `kilo` for Kilo's binary and adapter archive. No preinstalled `node_modules`,
host home/configuration, credentials or model calls are used. The host's unrelated
global SDK bootstrap still warns because its original SDK is not in this offline
cache; Kilo's baseline semantic-search warning remains. This qualifies the
Noosphere adapter graph and host-managed installation of its tarball. Run the
[public npm host check](#public-npm-host-check) separately after publication.

### Historical Node 24 snapshot

On Node 24.22.0 / npm 12.1.0, with isolated fixture installation and lifecycle
scripts disabled:

- 14 distinct installed-consumer runtime cases passed (7 per adapter).
- Both strict public TypeScript consumers passed with `skipLibCheck=false`.
- 11 adapter cases passed (OpenCode 6 including one existing regression, Kilo 5).
- Packed artifacts passed fresh-consumer installs, clean reinstalls, dependency
  tree checks and explicit public-registry audit snapshots. The final consumer
  trees contain TOML 5.0.1 only; the unrelated root TOML 4 controls were removed.
- Audit snapshots reported zero vulnerabilities. Renamed unpublished forks are
  not necessarily matched to all upstream advisories: zero is not complete fork
  security certification.
- Four upstream/fork archives were compared member-by-member. Two sequential,
  independent native static inspections found no local-qualification blocker.

Three LOW evidence/documentation notes were accepted: historical harness layout
coupling; enumerated-file hashing is not whole-directory/caches sealing; and the
retained bundled-client README still demonstrates a stale sibling `file:` edge.
That README example is inactive and must not be followed for consumer installs.
Correcting it in a future released artifact requires rebinding artifact hashes.
The second inspection's final reply timed out after saving its substantive report;
the same blind reviewer subsequently confirmed completion and its unchanged hash.
The timeout itself was not treated as approval and no third inspection was counted.

The historical private execution receipts/reports are not copied into Git: they
contain machine-local paths. The harness above makes new qualification repeatable;
it does not retroactively turn the historical local runs into hosted CI evidence.

## Adapter delivery and verification

The [October 2026 plan](RELEASE.md) covered the four dependency archives.
The separate [OpenCode](https://www.npmjs.com/package/@sweetsophia/opencode-noosphere-memory/v/1.15.5)
and [Kilo Code](https://www.npmjs.com/package/@sweetsophia/kilocode-noosphere-memory/v/1.15.5)
adapters shipped on npm with Noosphere 1.15.5. Both public tarballs matched the
reviewed packages and included the private client, plugin and SDK. Existing
installations pick up the repair when they upgrade.

For each [coordinated release](../../docs/COORDINATED-RELEASE.md), publish the
qualified `pack-adapter.mjs` archives, verify the registry bytes and repeat
the clean consumer checks.

TOML 5 returns null-prototype tables. Effect uses the default parser options,
which reject integers outside JavaScript’s safe range. The tests cover these
boundaries without claiming full TOML conformance.

### Public npm host check

After publication, replace `X.Y.Z` with the exact coordinated release version.
Give each host a disposable environment with fresh home, config, data,
state and cache directories, including a fresh npm cache. Allow access
to the public npm registry. Leave credentials and model providers unconfigured.

1. Configure OpenCode with `@sweetsophia/opencode-noosphere-memory@X.Y.Z`
   and Kilo Code with `@sweetsophia/kilocode-noosphere-memory@X.Y.Z`.
   Let each host install its plugin from npm. A bare name, `latest`, a local
   tarball or a preinstalled plugin cannot verify delivery of that version.
2. Read the adapter's `package.json` from the host's new installation. Require
   the expected scoped package name and version `X.Y.Z` in each host.
3. Check each host's tool registry for `noosphere_recall`, `noosphere_save`,
   `noosphere_status` and `noosphere_topics`. Confirm that the save schema
   exposes `restrictedTags` as an array. No model or tool call is needed.

Record both host versions and the installed adapter versions with the results.
Keep `host-probe.mjs` offline for the separate local checks above.

On 2026-12-15, OpenCode 1.19.5 and Kilo Code 7.8.27 each installed their
1.15.5 adapter from public npm in separate disposable Linux containers.
Both installed manifests matched the requested name and version. Both hosts
registered all four tools, exposed the expected `restrictedTags` array and
resolved TOML 5.0.1. This check covered plugin loading and schema discovery
without calling a model or a Noosphere server.

## Failure ownership and proxy maintenance

A failure to prove an owned writer group is quiescent is an intervention boundary,
not permission to drop the owner, clear the monitor or release the install lock.
The owner emits an explicit diagnostic and retains its lock/output; the hosted
qualification job has a finite timeout and its supervisor owns final intervention.
The process-ownership regression exercises this exceptional fail-closed state and
subsequent supervised cleanup. Ordinary child failure, timeout and cancellation
still stop writers and release ownership normally. Do not apply a timer-clearing
"fix" that permits unknown writers to outlive their owner.

The loopback registry forwards only to the fixed public npm origin and rejects
upstream redirects. The focused proxy test executes the actual forwarding core
against local HTTP fixtures: an upstream redirect must never reach its target.
Historical reconstruction is isolated from the consumer/server branch and lets
piped stdout drain naturally rather than calling process.exit(0).
