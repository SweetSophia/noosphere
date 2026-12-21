# Installing Noosphere

This guide separates the recommended guided installer from upgrades and manual
Docker Compose operation. If you only want a local Noosphere instance, start
with the guided path.

## Guided installation

### Prerequisites

Install these first:

- Docker with Docker Compose v2 (`docker compose`)
- Node.js 22 or newer
- `curl`, `jq`, `sha256sum`, `flock`, and `realpath`
- `iproute2` (`ip`) only when binding to a non-loopback IPv4 address

The installer checks its prerequisites before changing the machine.

### Run the installer

The published `v1.15.5` release assets are coupled to the coordinated
`v1.15.5` image, packages, and Hermes archive. Before running the installer,
confirm that the
[`v1.15.5` release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.5)
exists with all six installer assets. Merging the installer source does not by
itself publish those artifacts.

Use the [packaged launcher](#packaged-launcher) to install the published
1.15.5 image and integrations. The [verified two-file download](#auditable-download)
uses a pinned source revision. Its launcher selects 1.15.7 for the image and
OpenClaw and retains the **1.15.0** pins for Hermes, OpenCode and Kilo Code.

The installer can prompt through `/dev/tty`. It:

1. shows the resolved plan;
2. offers integrations it detects on the machine;
3. determines whether this is a fresh install, interrupted run, or upgrade;
4. verifies the downloaded sibling backend against the launcher's source
   checksum before execution;
5. generates distinct runtime credentials without printing them;
6. starts and verifies PostgreSQL, Redis, migrations, bootstrap, and Noosphere;
7. configures the integrations you selected.

In a source checkout, the launcher verifies the adjacent backend against
`SOURCE_BACKEND_SHA256`. The standalone fallback keeps its older remote URL
and `BACKEND_SHA256`. The packaged launcher verifies either path against
the same release backend.

On success, open:

```text
http://127.0.0.1:6578/wiki
```

The installer reports the actual URL if you selected a different bind address.

A work VM that already has Hermes, and later wants llama.cpp hybrid retrieval
against this installer runtime (Postgres is **not** on host `:5433`), follow
[Work VM: Hermes + installer + llama.cpp hybrid](HERMES-INSTALLER-HYBRID.md).

### Credentials

Generated administrator credentials are written to:

```text
~/.noosphere/credentials.json
```

The directory is mode `0700` and the file is mode `0600`. The normal installer
output reports only this path; it does not print the password or API key. Read
the file locally when you need to sign in:

```bash
less ~/.noosphere/credentials.json
```

The installer resolves relative host paths such as
`NOOSPHERE_CREDENTIALS_FILE=./keys.json` and `NOOSPHERE_SECRETS_FILE`
from the directory where you launch the installer. Supply a filename without
a trailing slash. Use a private directory you own, without symlink components
or group or public write access.
The installer can tighten its managed directories (`NOOSPHERE_HOME` and
`OPENCLAW_SECRETS_DIR`) to `0700`. It preserves existing permissions on other
custom parent directories. Before shutdown and key provisioning, it creates
and removes an empty temporary file in each required output directory to
check that it can save the credentials. It creates missing output directories
with mode `0700`. Core-only upgrades use the OpenClaw secret file only if
a required runtime value is missing from the environment and `.env`.

Runtime database and application secrets remain in `~/.noosphere/.env`, also
with mode `0600`. The protected credential file separates the bootstrap ADMIN
key from the default WRITE key and the persisted per-tool WRITE keys. Guided
installation explicitly provisions its **new dedicated bootstrap key** with
`allowedScopes: ["*"]`, because global key management requires both ADMIN
permission and literal full scope. That trusted opt-in is confined to the init
service; integration keys remain WRITE with `allowedScopes: []` (public articles
only). It is not a migration or blanket wildcard backfill.

A guided upgrade defaults to reusing the persisted bootstrap credential with its
existing permissions, scopes and principal binding. Bootstrap rejects a revoked
credential. If you explicitly request full access, it also rejects an existing
credential that is bound to an agent, lacks ADMIN permission or lacks `*` scope.

The installer checks credentials with a read-only query against the running
managed PostgreSQL container before it starts a planned upgrade. A revoked key,
an incompatible full-access request, or missing permission to create a required
integration key stops the upgrade before shutdown. If the app is running and
the database check cannot run, restore database health before retrying. An
interrupted database transition resumes through the existing recovery procedure.

Repair any unreadable or malformed credential JSON or invalid default integration
key before retrying. A missing file is allowed on a new install.

On the first PostgreSQL image switch, the installer checks credentials again
after pulling the candidate and before handing control to the transition
controller. The controller can replace both containers and has its own
[recovery procedure](POSTGRES-PGVECTOR-COMPOSE-UPGRADE.md).

For the later schema and bootstrap step, the installer pulls images before
stopping the app and checks credentials immediately before and after that stop.
If the latter check fails, it aborts before migration and tries to restart only
the app container it just stopped against the same running database. Verify app
health before retrying. If either container changed, inspect the stack before
restoring service manually. Keep other writers and direct database edits paused
during the upgrade. Bootstrap still validates the credential during init.

The installer reuses valid integration keys. Creating a replacement requires an
ADMIN bootstrap key with `*` scope. If bootstrap rejects the credential or key
creation returns HTTP 403, review the bootstrap key in the human ADMIN console or
replace it with a **new dedicated** credential. To persist a replacement, set
`NOOSPHERE_BOOTSTRAP_API_KEY` in the protected runtime `.env`. If the installer
needs to provision that new key in the database, export
`NOOSPHERE_BOOTSTRAP_FULL_ACCESS=true` before retrying. Keep existing integration
keys scoped to their intended access.

OpenClaw, Hermes, OpenCode, and Kilo Code receive only their scoped key; the
bootstrap key is never written to tool configuration. OpenClaw's secret-provider file also
excludes the bootstrap key. Use `/wiki/admin/keys` later if you want to narrow a
tool further with restricted scopes.

Use `--show-credentials` only when deliberate terminal display is acceptable.
It is never enabled by default.

### Installer options

For OpenClaw 2026.11.10, review [plugin consent and conversation
permissions](OPENCLAW-OFFICIAL-PLUGIN-SETUP.md#review-openclaw-permissions)
before using the 1.15.5 installer. Use `--core-only` if you want to configure
the plugin separately.

```text
--with openclaw,hermes,opencode,kilocode
--core-only
--non-interactive
--dry-run
--show-credentials
--help
```

In the [packaged launcher](#packaged-launcher) command, replace
`--with openclaw` with `--dry-run --core-only` to inspect the core upgrade
plan or with `--with hermes` to select Hermes.

`--non-interactive` requires either `--with` or `--core-only`; it never guesses
which agent configuration to mutate.

### Auditable download

This source command selects the 1.15.7 image and OpenClaw plugin. Wait for
the [1.15.7 release](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.7)
and all six installer assets before running it. For the current published
version, use the [packaged launcher](#packaged-launcher).

**Selecting OpenClaw resets `autoRecall: false` to `true`.** With hook
access, prompts and recent turns can reach Noosphere after restart. A
fetched or cached disabled server setting suppresses recall. If the lookup
fails without a cached setting, the plugin uses its local configuration.
Legacy-only hosts also get `allowPromptInjection: true`. To prevent automatic
queries, decline OpenClaw or add `--core-only` and keep `autoRecall: false`
locally. Review [OpenClaw permissions](OPENCLAW-OFFICIAL-PLUGIN-SETUP.md#review-openclaw-permissions)
before accepting the prompt.

For matching versions across all integrations, use the
[1.15.5 packaged launcher](#packaged-launcher).

Download the launcher and its reviewed backend into one private directory and
check both SHA-256 values before execution. Keeping the sibling filename is
essential: this source launcher retains an older published fallback for
standalone downloads, while these instructions select its reviewed sibling.
The older standalone fallback attempts to set `allowPromptInjection` on
every host. Newer OpenClaw versions may reject that field after core setup.
Keep both verified files together or use `--core-only` to skip OpenClaw.

For an existing installation using a custom image, export `NOOSPHERE_IMAGE` explicitly before running this block. The version-bound default does not reuse a persisted image automatically.

```bash
(
  set -e
  installer_dir="$(mktemp -d)"
  trap 'rm -rf "$installer_dir"' EXIT
  installer="$installer_dir/install.sh"
  backend="$installer_dir/install-openclaw.sh"
  unset NOOSPHERE_BACKEND_PATH NOOSPHERE_BACKEND_OVERRIDE_SHA256
  curl -fsSL https://raw.githubusercontent.com/SweetSophia/noosphere/a885c6df54330b20beb36bfbb73f01f9d35db5af/install.sh -o "$installer"
  curl -fsSL https://raw.githubusercontent.com/SweetSophia/noosphere/a885c6df54330b20beb36bfbb73f01f9d35db5af/install-openclaw.sh -o "$backend"
  printf '%s  %s\n' '1d52892e506f67c4b7d36d62bf783da236b43059aeb5a75ab906b1cc565d7460' "$installer" | sha256sum -c -
  printf '%s  %s\n' 'ad9286d882fe658d21cf075d407a51285b540d5791232abc987fae2cd95a12a9' "$backend" | sha256sum -c -
  NOOSPHERE_VERSION="${NOOSPHERE_VERSION:-1.15.7}" NOOSPHERE_IMAGE="${NOOSPHERE_IMAGE:-ghcr.io/sweetsophia/noosphere:1.15.7}" NOOSPHERE_PLUGIN_SPEC="${NOOSPHERE_PLUGIN_SPEC:-npm:@sweetsophia/openclaw-noosphere-memory@1.15.7}" bash "$installer"
)
```

The launcher independently verifies the sibling backend and optional Hermes
bundle before using them. The temporary directory is removed on exit.

### Packaged launcher

Selecting OpenClaw resets `autoRecall` to `true`. With hook access, prompts
and recent turns can reach Noosphere. Legacy-only hosts also get
`allowPromptInjection: true`. Review [OpenClaw permissions](OPENCLAW-OFFICIAL-PLUGIN-SETUP.md#review-openclaw-permissions)
before running the command. Replace `--with openclaw` with `--core-only`
to leave plugin settings unchanged.

The release assets are the coordinated path: the launcher, its backend and the
Hermes archive all carry the same `1.15.5` pins, so every surface the launcher
installs lands on one version. Download both files from the release, verify
both checksums, and run them.

```bash
(
  set -e
  installer_dir="$(mktemp -d)"
  trap 'rm -rf "$installer_dir"' EXIT
  installer="$installer_dir/install.sh"
  backend="$installer_dir/install-openclaw.sh"
  unset NOOSPHERE_BACKEND_PATH NOOSPHERE_BACKEND_OVERRIDE_SHA256
  curl -fsSL https://github.com/SweetSophia/noosphere/releases/download/v1.15.5/install.sh -o "$installer"
  curl -fsSL https://github.com/SweetSophia/noosphere/releases/download/v1.15.5/install-openclaw.sh -o "$backend"
  printf '%s  %s\n' 'bdbdc4f05305a3a227d9a41d72e583fd5a9c5f960e9d9a453017ac5850c367cb' "$installer" | sha256sum -c -
  printf '%s  %s\n' 'e967f08677cdd9de0c3195745784902821c1c6b2e6324fe976ea98c0242ed8bb' "$backend" | sha256sum -c -
  NOOSPHERE_VERSION="${NOOSPHERE_VERSION:-1.15.5}" NOOSPHERE_IMAGE="${NOOSPHERE_IMAGE:-ghcr.io/sweetsophia/noosphere:1.15.5}" NOOSPHERE_PLUGIN_SPEC="${NOOSPHERE_PLUGIN_SPEC:-npm:@sweetsophia/openclaw-noosphere-memory@1.15.5}" bash "$installer" --non-interactive --with openclaw
)
```

The published `.sha256` assets next to each file carry the same digests. The
command is non-interactive and selects its integrations explicitly; it never
guesses which agent configuration to mutate. Add `hermes`, `opencode` or
`kilocode` to the `--with` list to configure those surfaces as well - the
packaged launcher resolves the Hermes archive and the OpenCode and Kilo Code
packages to `1.15.5` too.

For Hermes alone, replace `--with openclaw` with `--with hermes`. The
[published 1.15.5 archive](https://github.com/SweetSophia/noosphere/releases/tag/v1.15.5)
still contains the pre-publication notice in its README. The launcher
verifies that exact archive before installing the provider.

Each setting is a default that the launcher applies when the environment does
not already carry one, so an operator who exported `NOOSPHERE_IMAGE`,
`NOOSPHERE_VERSION` or `NOOSPHERE_PLUGIN_SPEC` keeps their own value. The
custom-image caveat from the audited block applies here too: for an existing
installation using a custom image, export `NOOSPHERE_IMAGE` explicitly before
running this block. The version-bound default does not reuse a persisted image
automatically, so without that export the stock `1.15.5` image replaces it.

## Fresh install versus upgrade

The same entry point handles both lifecycle paths, but they are not equivalent.

### Fresh installation

A fresh installation has no existing Noosphere runtime state or PostgreSQL data
volume. The controller creates the pinned Compose project, named volumes,
secrets, new-install authorization evidence, database, and application.

### Existing installation

When existing state is detected, the controller uses its guarded resume or
upgrade path. It preserves the named `noosphere_postgres_data` volume, validates
existing evidence, and uses the offline, restore-tested PostgreSQL transition
when an image change requires it. It does not treat the database as disposable.

Before upgrading a customized installation:

1. run the installer with `--dry-run`;
2. preserve your current configuration, database backup, and local repair
   records;
3. review the proposed image and plugin versions;
4. use the detailed
   [PostgreSQL pgvector Compose upgrade](POSTGRES-PGVECTOR-COMPOSE-UPGRADE.md)
   guide if the database transition is not already complete.

Do not replace this with an unrestricted `docker compose pull && docker compose
up`. Existing installations can contain state and local repairs that a naive
fresh-install procedure cannot preserve.

OpenClaw-specific upgrade, troubleshooting, and uninstall procedures are in
[OpenClaw official plugin setup](OPENCLAW-OFFICIAL-PLUGIN-SETUP.md).

## Manual Docker Compose installation

Use this path when you need to control every environment variable or integrate
Noosphere into another deployment system. It is intentionally more detailed
than the guided Quick Start.

```bash
git clone --branch v1.15.5 --depth 1 https://github.com/SweetSophia/noosphere.git
cd noosphere
cp noosphere.env.example .env
```

Edit `.env` and set at least:

- `NOOSPHERE_VERSION=1.15.5`
- distinct `POSTGRES_PASSWORD`, `POSTGRES_MIGRATION_PASSWORD`, and
  `POSTGRES_APP_PASSWORD` values
- `NEXTAUTH_SECRET`
- `NOOSPHERE_ADMIN_PASSWORD`
- `NOOSPHERE_BOOTSTRAP_API_KEY`

Then authorize and initialize a new, absent PostgreSQL volume:

```bash
mkdir -p .noosphere/postgres-pgvector-backups
chmod 700 .noosphere/postgres-pgvector-backups
guard=(./scripts/switch-pgvector-compose.sh --compose-file "$PWD/docker-compose.noosphere.yml" \
  --env-file "$PWD/.env" --db-container noosphere-openclaw-db \
  --app-container noosphere-openclaw-app --backup-dir "$PWD/.noosphere/postgres-pgvector-backups")
"${guard[@]}" --prepare-new-install
docker compose -f docker-compose.noosphere.yml --env-file .env up -d db redis
docker compose -f docker-compose.noosphere.yml --env-file .env run --rm -T init
"${guard[@]}" --record-new-install
docker compose -f docker-compose.noosphere.yml --env-file .env up -d app
```

That sequence is valid only for an absent PostgreSQL volume. If
`noosphere_postgres_data` already exists, follow the existing-volume transition
guide before starting the candidate database image.

### Explicit bootstrap full access

Direct Compose/bootstrap defaults to `NOOSPHERE_BOOTSTRAP_FULL_ACCESS=false`.
A newly inserted key then receives `allowedScopes: []`, which cannot manage
keys even with ADMIN permission. To deliberately provision a **new dedicated**
global-management credential, set `NOOSPHERE_BOOTSTRAP_FULL_ACCESS=true` in the
protected `.env` before running init (ADMIN permission is required). The bootstrap
process accepts only exact `true` and `false` strings. The Compose templates use
`${NOOSPHERE_BOOTSTRAP_FULL_ACCESS:-false}`, so an unset or empty Compose input
resolves to `false` before bootstrap; an empty value passed directly to the
bootstrap process is rejected.

The option never changes a row with a matching key hash. A conflicting scoped,
less-privileged, revoked or principal-bound credential is not upgraded or
reactivated; full-access provisioning aborts and rolls back its transaction.
An already unbound, active ADMIN key containing literal `"*"` can be reused
without changing its scopes or other metadata. Direct callers that do not opt
in can also reuse active scoped credentials unchanged.

The guided installer resolves this knob from the operator's environment only.
Its own dedicated bootstrap credential receives the full-scope grant so it can
mint per-tool WRITE credentials; an upgrade that reuses the credential the
installer already persisted never requests the grant, because that key must
not be widened, and an explicitly empty export resolves to `false` instead of
the widest scope. The `NOOSPHERE_BOOTSTRAP_FULL_ACCESS` entry in the protected
`.env` governs Direct Compose only and is not read by the guided installer:
the installer reports the effective value and its provenance when it renders
the Compose file, and exporting `NOOSPHERE_BOOTSTRAP_FULL_ACCESS=true|false`
before a guided run overrides the decision explicitly.

### Bootstrap credential file rules

These rules apply to direct Compose/bootstrap operation. The guided installer
avoids this container-lifecycle problem by generating and persisting credentials
on the host first.

If `NOOSPHERE_ADMIN_PASSWORD` or `NOOSPHERE_BOOTSTRAP_API_KEY` is omitted, the
init container writes the generated values to
`/tmp/noosphere-bootstrap-secrets/secrets.json`. The file is mode `0600`, its
parent directory is mode `0700`, and logs contain only the path.

The default `/tmp/...` path disappears when the init container exits. To persist
the file in the uploads volume, set:

```text
NOOSPHERE_BOOTSTRAP_SECRETS_FILE=/app/uploads/bootstrap-secrets/secrets.json
```

The target must be inside a dedicated `bootstrap-secrets` directory. Paths
directly under shared directories such as `/tmp` or `/app/uploads` are rejected.
This restriction is intentional and is not weakened by the guided installer.

## Source development

For a source checkout, use `noosphere.env.example`, `docker-compose.yml`, and the guarded
new-volume or existing-volume procedure above. The local-development commands
remain in the repository [README](../README.md#local-development).

Optional pgvector hybrid storage remains a separate activation step. Operator
how-to (llama.cpp local embeddings):
[HYBRID-RETRIEVAL-ACTIVATION.md](HYBRID-RETRIEVAL-ACTIVATION.md) for source
Compose, or [HERMES-INSTALLER-HYBRID.md](HERMES-INSTALLER-HYBRID.md) for the
guided-installer runtime. SQL/privilege contract:
[docker/hybrid-storage/README.md](../docker/hybrid-storage/README.md).
