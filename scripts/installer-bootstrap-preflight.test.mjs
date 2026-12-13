import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../install-openclaw.sh", import.meta.url));
const bootstrap = "noo_fixture_bootstrap";
const defaultKey = "noo_fixture_default";
const toolKey = "noo_fixture_tool";
const appId = "a".repeat(64);
const dbId = "b".repeat(64);
const hash = (key) => createHash("sha256").update(key).digest("hex");

function installFixture(t, options = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "noosphere-bootstrap-preflight-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const bin = path.join(root, "bin");
  const cwd = options.relativePlugin ? path.join(root, "invocation") : root;
  const backup = path.join(root, "backups/postgres-pgvector");
  const bootstrapKey = options.bootstrapKey ?? bootstrap;
  mkdirSync(bin);
  mkdirSync(backup, { recursive: true });
  if (options.persisted !== false) {
    const settings = [`NOOSPHERE_BOOTSTRAP_API_KEY=${bootstrapKey}`];
    if (options.recovered) settings.push("NOOSPHERE_PORT=6578");
    if (options.completeEnv) {
      for (const key of ["POSTGRES_PASSWORD", "POSTGRES_MIGRATION_PASSWORD", "POSTGRES_APP_PASSWORD",
        "POSTGRES_HYBRID_ADMIN_PASSWORD", "POSTGRES_HYBRID_WORKER_PASSWORD", "NEXTAUTH_SECRET", "NOOSPHERE_ADMIN_PASSWORD"]) {
        settings.push(`${key}=value_${key}`);
      }
    }
    writeFileSync(path.join(root, ".env"), settings.join("\n") + "\n", { mode: 0o600 });
  }
  const sourceCompose = "# fixture source compose\n";
  writeFileSync(path.join(root, "docker-compose.yml"), sourceCompose);
  const credentialsFile = path.join(root, "credentials.json");
  const secretFile = path.join(root, "openclaw.json");
  if (options.linkedSecret) symlinkSync(credentialsFile, secretFile);
  const locked = path.join(root, "read-only");
  if (options.readOnlyOutput) mkdirSync(locked, { mode: 0o500 });
  const outputPath = (name, file) => {
    if (options.readOnlyOutput === name) return path.join(locked, path.basename(file));
    if (options.invalidOutput === name) return `./missing-${name}.json/`;
    return file;
  };
  if (options.directory) mkdirSync(credentialsFile);
  else if (!options.missing) writeFileSync(credentialsFile, options.contents ?? JSON.stringify({
    apiKey: options.defaultKey ?? defaultKey,
    integrationApiKeys: { opencode: toolKey, kilocode: "noo_fixture_unselected" },
  }), { mode: 0o600 });
  if (options.recovered) {
    const pluginDir = path.join(cwd, ".docker", "cli-plugins");
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(path.join(pluginDir, "version.txt"), "fixture-compose\n");
    writeFileSync(path.join(root, "compose-wrapper"), '#!/bin/sh\ncat "$(dirname "$0")/version.txt"\n', { mode: 0o700 });
    symlinkSync(path.join(root, "compose-wrapper"), path.join(pluginDir, "docker-compose"));
    if (options.dockerChangesDirectory) {
      const other = path.join(root, ".docker", "cli-plugins");
      mkdirSync(other, { recursive: true });
      writeFileSync(path.join(other, "docker-compose"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
    }
    writeFileSync(path.join(backup, "noosphere_postgres_data.phase-a2b.json"),
      JSON.stringify({ mode: "switch", phase: "recovered", appWasRunning: options.wasRunning ?? true }), { mode: 0o600 });
    writeFileSync(path.join(bin, "guard"), `#!/bin/bash
set -eu
root=$(dirname "$(dirname "$0")")
[[ $DOCKER_HOST == unix:///fixture/docker.sock && $XDG_RUNTIME_DIR == "$root" ]] || exit 95
[[ $NOOSPHERE_A2B_LOCK_FD == 8 && $(readlink /proc/$$/fd/8) == "$NOOSPHERE_A2B_LOCK_PATH" ]] || exit 95
[[ $* == "--compose-file $root/docker-compose.yml --env-file $root/.env --db-container noosphere-openclaw-db --app-container noosphere-openclaw-app --backup-dir $root/backups/postgres-pgvector" ]] || exit 95
if env | grep -Eq '^(NOOSPHERE_PORT|APP_URL|NOOSPHERE_IMAGE|COMPOSE_PROJECT_NAME|POSTGRES_PASSWORD)='; then exit 96; fi
grep -qx 'NOOSPHERE_PORT=6578' "$root/.env"
[[ $DOCKER_CONFIG == "$root"/.recovery-docker.* ]] || exit 97
[[ $(jq -er '.cliPluginsExtraDirs[0]' "$DOCKER_CONFIG/config.json") == "$root/${path.relative(root, pluginDir)}" ]] || exit 97
[[ $(docker compose version) == fixture-compose ]] || exit 98
echo guard >> "$root/trace"
exit 42
`, { mode: 0o700 });
  } else if (!options.switchRequired) {
    writeFileSync(path.join(backup, "noosphere_postgres_data.phase-a2b.json"), '{"mode":"new-install","phase":"complete"}');
  }

  writeFileSync(path.join(bin, "docker"), `#!/bin/bash
set -euo pipefail
${options.dockerChangesDirectory ? 'cd "$(dirname "$(dirname "$0")")"' : ""}
case "$*" in
  'compose --env-file /dev/null -p noosphere-discovery -f - config --no-interpolate --format json')
    jq -e '.services.probe.volumes == ["./:/probe"]' >/dev/null
    jq -n --arg cwd "$PWD" '{services:{probe:{volumes:[{source:$cwd}]}}}'
    exit ${options.failedProbe ? 1 : 0} ;;
  'compose version')
    if [[ -v DOCKER_CONFIG ]]; then
      plugin_dir=$(jq -er '.cliPluginsExtraDirs[0]' "$DOCKER_CONFIG/config.json")
      "$plugin_dir/docker-compose" version
    fi ;;
  'info --format {{json .ClientInfo.Plugins}}')
    plugin_dir="${options.relativePlugin ? "." : "$HOME"}/.docker/cli-plugins"
    if [[ -v DOCKER_CONFIG ]]; then
      plugin_dir=$(jq -er '.cliPluginsExtraDirs[0]' "$DOCKER_CONFIG/config.json")
    fi
    printf '[{"Name":"compose","Path":"%s/docker-compose"}]\\n' "$plugin_dir" ;;
  'ps --no-trunc --filter name=^/noosphere-openclaw-db$ --format {{.ID}}')
    if grep -qx stop "$FIXTURE_TRACE" && [[ $FIXTURE_REPLACE_DB == true ]]; then
      echo ${"c".repeat(64)}
    elif [[ $FIXTURE_DB == running ]]; then echo ${dbId}; fi ;;
  'ps --no-trunc --filter name=^/noosphere-openclaw-app$ --format {{.ID}}')
    if [[ $FIXTURE_APP == running ]] && ! grep -qx stop "$FIXTURE_TRACE"; then echo ${appId}; fi ;;
  'inspect --format '*'/var/lib/postgresql/data'*' ${dbId}')
    printf '%s\\n' "$FIXTURE_VOLUME" ;;
  'inspect noosphere-openclaw-db')
    [[ $FIXTURE_DB != absent ]] ;;
  'inspect --format {{.Id}} {{.State.Status}} noosphere-openclaw-app')
    echo "$FIXTURE_STOPPED_APP" ;;
  'volume inspect noosphere_postgres_data')
    [[ $FIXTURE_DB != absent ]] ;;
  'exec -i -e PGCONNECT_TIMEOUT=5 -e PGOPTIONS=-c statement_timeout=5000 ${dbId} psql -XAtq -w -v ON_ERROR_STOP=1 -U noosphere -d noosphere')
    if grep -qx stop "$FIXTURE_TRACE"; then
      FIXTURE_PROBE=$FIXTURE_AFTER_STOP
    elif grep -qx probe "$FIXTURE_TRACE"; then
      FIXTURE_PROBE=$FIXTURE_BEFORE_STOP
    fi
    echo probe >> "$FIXTURE_TRACE"
    cat > "$FIXTURE_SQL"
    [[ $FIXTURE_PROBE != error ]] || exit 2
    printf '%s\\n' "$FIXTURE_PROBE" ;;
  'stop --time 60 ${appId}')
    echo stop >> "$FIXTURE_TRACE" ;;
  'start ${appId}')
    echo restart >> "$FIXTURE_TRACE"
    [[ $FIXTURE_RESTART == success ]] ;;
  'compose pull') echo pull >> "$FIXTURE_TRACE"; [[ $FIXTURE_PULL == success ]] ;;
  'compose up -d db redis') exit 42 ;;
  *) echo "unexpected fixture Docker command" >&2; exit 93 ;;
esac
`, { mode: 0o700 });
  // Keep the host checks offline. Use real jq on the local fixtures.
  writeFileSync(path.join(bin, "curl"), '#!/bin/bash\necho curl >> "$FIXTURE_TRACE"\nexit 94\n', { mode: 0o700 });
  writeFileSync(path.join(bin, "openclaw"), `#!/bin/bash
[[ "$*" == "config validate --json" ]] || exit 96
printf '%s\\n' "$FIXTURE_VALIDATION"
[[ "$FIXTURE_VALIDATION" == '{"valid":true}' ]]
`, { mode: 0o700 });
  const harness = path.join(root, "run.sh");
  if (options.pendingController) {
    writeFileSync(path.join(root, "controller-state.json"), '{"phase":"prepared"}', { mode: 0o600 });
  }
  writeFileSync(harness, `source "$1"
command() {
  if [[ $FIXTURE_MISSING_CLI == true && $* == "-v openclaw" ]]; then return 1; fi
  builtin command "$@"
}
acquire_postgres_operation_lock() {
  POSTGRES_LOCK_DOCKER_HOST=unix:///fixture/docker.sock
  export NOOSPHERE_A2B_LOCK_FD=8 NOOSPHERE_A2B_LOCK_PATH=$NOOSPHERE_HOME/op.lock
  exec 8>"$NOOSPHERE_A2B_LOCK_PATH"
  flock -n 8
}
prepare_postgres_controller_runtime() {
  POSTGRES_CONTROLLER_HOME=$NOOSPHERE_HOME/controller-home
  POSTGRES_SWITCH_SCRIPT=$NOOSPHERE_HOME/bin/guard
  POSTGRES_CONTROLLER_ROOT=$NOOSPHERE_HOME
  POSTGRES_CONTROLLER_STATE=$NOOSPHERE_HOME/controller-state.json
  POSTGRES_CONTROLLER_SOURCE=$NOOSPHERE_HOME/source.yml
  POSTGRES_CONTROLLER_CANDIDATE=$NOOSPHERE_HOME/candidate.yml
}
assert_postgres_controller_bootstrap_node() { :; }
run_existing_postgres_controller_transition() { echo resume >> "$FIXTURE_TRACE"; }
reacquire_postgres_operation_lock_from_manifest() { echo reacquire >> "$FIXTURE_TRACE"; }
route_postgres_install_transition() {
  if [[ $existing_switch_required == true ]]; then
    echo controller >> "$FIXTURE_TRACE"
    if [[ $FIXTURE_CONTROLLER != complete ]]; then exit 42; fi
  fi
}
main
`);
  const trace = path.join(root, "trace");
  const sql = path.join(root, "probe.sql");
  writeFileSync(trace, "");
  writeFileSync(sql, "");
  const result = spawnSync("/bin/bash", [harness, backend], {
    cwd,
    encoding: "utf8",
    timeout: 15_000,
    env: {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: root,
      TMPDIR: root,
      XDG_RUNTIME_DIR: root,
      ...(options.recovered ? { NOOSPHERE_PORT: "6678", COMPOSE_PROJECT_NAME: "unrelated", NOOSPHERE_IMAGE: "upgrade:only" } : {}),
      APP_URL: "http://127.0.0.1:6578",
      NOOSPHERE_HOME: root,
      NOOSPHERE_INSTALL_OPENCLAW: String(options.openclaw ?? false),
      ...(options.acceptCapabilities === undefined ? {} : { NOOSPHERE_OPENCLAW_ACCEPT_CAPABILITIES: options.acceptCapabilities }),
      NOOSPHERE_CREDENTIALS_FILE: outputPath("installer", credentialsFile),
      NOOSPHERE_SECRETS_FILE: outputPath("openclaw", secretFile),
      NOOSPHERE_INSTALLER_INTEGRATIONS: options.integrations ?? "",
      ...(options.fullAccess === undefined ? {} : { NOOSPHERE_BOOTSTRAP_FULL_ACCESS: options.fullAccess }),
      FIXTURE_TRACE: trace,
      FIXTURE_MISSING_CLI: String(options.missingCli ?? false),
      FIXTURE_VALIDATION: JSON.stringify(options.validation ?? { valid: true }),
      FIXTURE_SQL: sql,
      FIXTURE_PROBE: options.probe ?? "scoped\nf",
      FIXTURE_BEFORE_STOP: options.beforeStop ?? options.probe ?? "scoped\nf",
      FIXTURE_AFTER_STOP: options.afterStop ?? options.probe ?? "scoped\nf",
      FIXTURE_REPLACE_DB: String(options.replaceDatabase ?? false),
      FIXTURE_STOPPED_APP: options.stoppedApp ?? `${appId} exited`,
      FIXTURE_PULL: options.pull ?? "success",
      FIXTURE_RESTART: options.restart ?? "success",
      FIXTURE_CONTROLLER: options.controller ?? "halt",
      FIXTURE_DB: options.database ?? "running",
      FIXTURE_APP: options.app ?? "running",
      FIXTURE_VOLUME: options.volume ?? "noosphere_postgres_data",
    },
  });
  assert.ifError(result.error);
  if (options.readOnlyOutput) assert.equal(statSync(locked).mode & 0o777, 0o500);
  const output = result.stdout + result.stderr;
  for (const key of [bootstrapKey, defaultKey, toolKey, "private_fixture_value"]) assert.ok(!output.includes(key));
  return {
    status: result.status,
    output,
    trace: readFileSync(trace, "utf8").trim(),
    sql: readFileSync(sql, "utf8"),
    fullAccess: readFileSync(path.join(root, "docker-compose.yml"), "utf8")
      .match(/^      NOOSPHERE_BOOTSTRAP_FULL_ACCESS: "(true|false)"$/m)?.[1],
    composeUnchanged: readFileSync(path.join(root, "docker-compose.yml"), "utf8") === sourceCompose,
  };
}

for (const [label, options] of [
  ["invalid JSON", { contents: '{"apiKey":"private_fixture_value",' }],
  ["null", { contents: "null" }], ["array", { contents: "[]" }],
  ["number", { contents: "42" }], ["directory", { directory: true }],
]) {
  test(`an unusable credentials file stops an ADMIN upgrade (${label})`, (t) => {
    const result = installFixture(t, { ...options, probe: "admin\nt" });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /Bootstrap preflight: cannot read a valid credentials JSON object/);
    assert.equal(result.trace, "");
    assert.ok(result.composeUnchanged);
  });
}

test("a host rejecting the previous installer hook stops before database or service changes", (t) => {
  const validation = {
    valid: false,
    issues: [{ path: "plugins.entries.noosphere-memory.hooks", message: 'Unrecognized key: "allowPromptInjection"' }],
  };
  const result = installFixture(t, { openclaw: true, validation, completeEnv: true });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /plugins\.entries\.noosphere-memory\.hooks\.allowPromptInjection/);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

for (const [app, wasRunning, relativePlugin = false] of [
  ["running", true],
  ["stopped", true],
  ["stopped", false],
  ["running", true, true],
]) {
  test(`legacy recovered switch uses saved settings before OpenClaw rejection (${app}, wasRunning=${wasRunning}, relativePlugin=${relativePlugin})`, (t) => {
    const result = installFixture(t, {
      recovered: true, app, wasRunning, relativePlugin, completeEnv: true, openclaw: true,
      validation: { valid: false, issues: [{ path: "plugins", message: "invalid" }] },
    });
    assert.equal(result.status, 42, result.output);
    assert.equal(result.trace, "guard");
    assert.ok(result.composeUnchanged);
  });
}

for (const [reason, options] of [
  ["the Docker launcher changes directory", { dockerChangesDirectory: true }],
  ["Compose returns a plausible path but exits unsuccessfully", { failedProbe: true }],
]) {
  test(`legacy recovery rejects an ambiguous relative plugin when ${reason}`, (t) => {
    const result = installFixture(t, {
      recovered: true, app: "running", wasRunning: true, completeEnv: true,
      relativePlugin: true, ...options,
    });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /absolute.*cliPluginsExtraDirs/);
    assert.equal(result.trace, "");
    assert.ok(result.composeUnchanged);
  });
}

test("legacy rollback never stops a serving writer that contradicts the journal", (t) => {
  const result = installFixture(t, {
    recovered: true, app: "running", wasRunning: false, completeEnv: true, openclaw: true,
  });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /running app conflicts with the recovery journal/);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

for (const [label, options, expected] of [
  ["invalid config", { validation: { valid: false, issues: [{ path: "plugins", message: "invalid" }] } }, /openclaw config validate/],
  ["missing CLI", { missingCli: true }, /Missing required command: openclaw/],
  ["invalid consent", { acceptCapabilities: "yes" }, /NOOSPHERE_OPENCLAW_ACCEPT_CAPABILITIES/],
]) {
  test(`pending controller recovery precedes OpenClaw rejection for ${label}`, (t) => {
    const result = installFixture(t, { pendingController: true, completeEnv: true, openclaw: true, ...options });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, expected);
    assert.equal(result.trace, "resume\nreacquire");
    assert.ok(result.composeUnchanged);
  });
}

test("other validation errors stop the upgrade without logging the report", (t) => {
  const validation = { valid: false, issues: [{ path: "other", message: "private_fixture_value" }] };
  const result = installFixture(t, { openclaw: true, validation, completeEnv: true });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /openclaw config validate/);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

test("a fresh OpenClaw profile without a config file can proceed", (t) => {
  const validation = { valid: false, error: { type: "cli_error", message: "file not found" } };
  const result = installFixture(t, { openclaw: true, validation, completeEnv: true });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe");
});

test("invalid OpenClaw consent stops before any new transition", (t) => {
  const result = installFixture(t, { openclaw: true, acceptCapabilities: "yes" });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /NOOSPHERE_OPENCLAW_ACCEPT_CAPABILITIES/);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

test("a malformed default integration key fails before the controller even with ADMIN access", (t) => {
  const result = installFixture(t, { defaultKey: "private_fixture_value", probe: "admin\nt", switchRequired: true });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /default integration key has an unexpected format/);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

for (const name of ["installer", "openclaw"]) {
  test(`a missing ${name} target with a trailing slash blocks shutdown and provisioning`, (t) => {
    const result = installFixture(t, { invalidOutput: name, openclaw: name === "openclaw", probe: "admin\nt" });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /credential output must name a file/);
    assert.equal(result.trace, "");
    assert.ok(result.composeUnchanged);
  });
  test(`an unwritable ${name} directory blocks shutdown and provisioning`, (t) => {
    if (process.getuid() === 0) return t.skip("root can write through mode 0500");
    const result = installFixture(t, { readOnlyOutput: name, openclaw: name === "openclaw", probe: "admin\nt" });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /cannot create a temporary credential file/);
    assert.equal(result.trace, "");
    assert.ok(result.composeUnchanged);
  });
}

test("a complete core-only upgrade ignores an unused OpenClaw symlink", (t) => {
  const result = installFixture(t, { completeEnv: true, linkedSecret: true });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe");
});

for (const openclaw of [false, true]) {
  test(`a symlinked OpenClaw file is refused for ${openclaw ? "selected output" : "fallback input"}`, (t) => {
    const result = installFixture(t, { openclaw, completeEnv: openclaw, linkedSecret: true });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /Refusing symlinked credential path component/);
    assert.equal(result.trace, "");
  });
}

test("missing credentials can be provisioned by a full-scope ADMIN", (t) => {
  const result = installFixture(t, { missing: true, probe: "admin\nt" });
  assert.equal(result.status, 42, result.output);
  assert.match(result.sql, /string_to_array\('-', ','\)/);
});

test("invalid credential JSON also aborts before preparing a fresh database", (t) => {
  const result = installFixture(t, { contents: "null", database: "absent", app: "absent", switchRequired: true });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "");
  assert.ok(result.composeUnchanged);
});

for (const switchRequired of [false, true]) {
  const boundary = switchRequired ? "transition handoff" : "app stop";
  test(`a revoked bootstrap key is rejected before ${boundary}`, (t) => {
    const result = installFixture(t, { switchRequired, probe: "revoked\nf" });
    assert.match(result.output, /Bootstrap preflight: the selected credential is revoked/);
    assert.equal(result.status, 1, result.output);
    assert.equal(result.trace, "probe");
    assert.ok(result.composeUnchanged);
  });
}

test("an active scoped bootstrap key can proceed when the selected credentials can be reused", (t) => {
  const result = installFixture(t, { integrations: "openclaw,opencode" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe");
  assert.equal(result.fullAccess, "false");
  assert.ok(result.sql.includes(hash(bootstrap)));
  assert.ok(result.sql.includes(`${hash(defaultKey)},${hash(toolKey)}`));
  assert.ok(!result.sql.includes(hash("noo_fixture_unselected")));
  assert.ok(!result.sql.includes(bootstrap));
});

test("a scoped key is rejected before shutdown when an integration key needs provisioning", (t) => {
  const result = installFixture(t, { integrations: "opencode", probe: "scoped\nt" });
  assert.match(result.output, /Bootstrap preflight: creating an integration key requires ADMIN and full scope/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("a bootstrap key with the wrong format is rejected when key creation is needed", (t) => {
  const result = installFixture(t, { bootstrapKey: "unusable_fixture_key", probe: "admin\nt" });
  assert.match(result.output, /Bootstrap preflight: the selected credential has an unexpected format/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("an explicit full-access request rejects an existing bound ADMIN key before shutdown", (t) => {
  const result = installFixture(t, { fullAccess: "true", probe: "bound-admin\nf" });
  assert.match(result.output, /Bootstrap preflight: full access requires an unbound ADMIN key/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("a new key with explicit full access can be provisioned during init", (t) => {
  const result = installFixture(t, { fullAccess: "true", probe: "absent\nt" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe");
  assert.equal(result.fullAccess, "true");
});

test("a valid bootstrap key allows the PostgreSQL transition to start after the lookup", (t) => {
  const result = installFixture(t, { switchRequired: true, probe: "admin\nt" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\ncontroller");
});

test("an inconclusive lookup preserves the running app and gives a database diagnostic", (t) => {
  const result = installFixture(t, { probe: "error" });
  assert.match(result.output, /Bootstrap preflight: could not read credential status/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("a running app without its running database cannot start a planned upgrade", (t) => {
  const result = installFixture(t, { database: "stopped" });
  assert.match(result.output, /Bootstrap preflight: the managed database is not running/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "");
});

test("a database with a different data volume is rejected before any credential lookup", (t) => {
  const result = installFixture(t, { volume: "some-other-volume" });
  assert.match(result.output, /Bootstrap preflight: the database container does not mount noosphere_postgres_data/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "");
});

test("a fresh installation does not require a live database lookup", (t) => {
  const result = installFixture(t, { database: "absent", app: "absent", switchRequired: true, persisted: false });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "pull");
  assert.equal(result.fullAccess, "true");
});

for (const switchRequired of [false, true]) {
  test(`recheck after ${switchRequired ? "controller completion and " : ""}pull keeps the running app up`, (t) => {
    const result = installFixture(t, { switchRequired, controller: "complete", beforeStop: "revoked\nf" });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /credential is revoked/);
    assert.equal(result.trace, switchRequired ? "probe\ncontroller\npull\nprobe" : "probe\npull\nprobe");
  });
}

for (const afterStop of ["revoked\nf", "scoped\nt", "error"]) {
  test(`a failed check during shutdown restores the original app (${afterStop.split("\n")[0]})`, (t) => {
    const result = installFixture(t, { afterStop });
    assert.equal(result.status, 1, result.output);
    assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe\nrestart");
    assert.match(result.output, /Restarted the previous application container/);
  });
}

test("a database replacement during shutdown prevents automatic recovery", (t) => {
  const result = installFixture(t, { replaceDatabase: true });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop");
  assert.match(result.output, /database container changed/);
});

test("a replacement app with the same short ID cannot be restarted", (t) => {
  const result = installFixture(t, { stoppedApp: `${appId.slice(0, 63)}f exited` });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop");
  assert.match(result.output, /cannot confirm that the original application container is stopped/);
});

test("a failed image pull keeps the app running", (t) => {
  const result = installFixture(t, { pull: "fail" });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe\npull");
});

test("failed recovery leaves an explicit diagnostic", (t) => {
  const result = installFixture(t, { afterStop: "revoked\nf", restart: "fail" });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe\npull\nprobe\nstop\nprobe\nrestart");
  assert.match(result.output, /could not restart the previous application container/);
});

test("a previously stopped app is never started for recovery", (t) => {
  const result = installFixture(t, { app: "stopped" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\npull");
});

test("a malformed database reply stops the run before shutdown", (t) => {
  const result = installFixture(t, { probe: "scoped\nf\ntrailing" });
  assert.match(result.output, /Unexpected query result/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});
