import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../install-openclaw.sh", import.meta.url));
const bootstrap = "noo_fixture_bootstrap";
const defaultKey = "noo_fixture_default";
const toolKey = "noo_fixture_tool";
const hash = (key) => createHash("sha256").update(key).digest("hex");

function installFixture(t, options = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "noosphere-bootstrap-preflight-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const bin = path.join(root, "bin");
  const backup = path.join(root, "backups/postgres-pgvector");
  const bootstrapKey = options.bootstrapKey ?? bootstrap;
  mkdirSync(bin);
  mkdirSync(backup, { recursive: true });
  writeFileSync(path.join(root, ".env"), `NOOSPHERE_BOOTSTRAP_API_KEY=${bootstrapKey}\n`, { mode: 0o600 });
  const sourceCompose = "# fixture source compose\n";
  writeFileSync(path.join(root, "docker-compose.yml"), sourceCompose);
  writeFileSync(path.join(root, "credentials.json"), JSON.stringify({
    apiKey: defaultKey,
    integrationApiKeys: { opencode: toolKey, kilocode: "noo_fixture_unselected" },
  }), { mode: 0o600 });
  if (!options.switchRequired) {
    writeFileSync(path.join(backup, "noosphere_postgres_data.phase-a2b.json"), '{"mode":"new-install","phase":"complete"}');
  }

  writeFileSync(path.join(bin, "docker"), `#!/bin/bash
set -euo pipefail
case "$*" in
  'compose version') ;;
  'ps --filter name=^/noosphere-openclaw-db$ --format {{.ID}}')
    if [[ $FIXTURE_DB == running ]]; then echo 1234567890ab; fi ;;
  'ps --filter name=^/noosphere-openclaw-app$ --format {{.ID}}')
    if [[ $FIXTURE_APP == running ]]; then echo ab1234567890; fi ;;
  'inspect --format '*'/var/lib/postgresql/data'*' 1234567890ab')
    printf '%s\\n' "$FIXTURE_VOLUME" ;;
  'inspect noosphere-openclaw-db')
    [[ $FIXTURE_DB != absent ]] ;;
  'inspect noosphere-openclaw-app')
    [[ $FIXTURE_APP == running ]] ;;
  'inspect noosphere-openclaw-app --format {{.State.Running}}')
    echo true ;;
  'volume inspect noosphere_postgres_data')
    [[ $FIXTURE_DB != absent ]] ;;
  'exec -i -e PGCONNECT_TIMEOUT=5 -e PGOPTIONS=-c statement_timeout=5000 1234567890ab psql -XAtq -w -v ON_ERROR_STOP=1 -U noosphere -d noosphere')
    echo probe >> "$FIXTURE_TRACE"
    cat > "$FIXTURE_SQL"
    [[ $FIXTURE_PROBE != error ]] || exit 2
    printf '%s\\n' "$FIXTURE_PROBE" ;;
  'stop --time 60 noosphere-openclaw-app')
    echo stop >> "$FIXTURE_TRACE" ;;
  'compose pull') exit 42 ;;
  *) echo "unexpected fixture Docker command" >&2; exit 93 ;;
esac
`, { mode: 0o700 });
  // The host-side dependency check needs curl and jq. These fixtures never
  // contact the network and only read the two local journal fields.
  writeFileSync(path.join(bin, "curl"), "#!/bin/bash\nexit 94\n", { mode: 0o700 });
  writeFileSync(path.join(bin, "jq"), `#!/bin/bash
[[ $1 == -e && $3 == "$NOOSPHERE_HOME/backups/postgres-pgvector/noosphere_postgres_data.phase-a2b.json" ]] || exit 95
case "$2" in
  *'or .mode == "new-install") and .phase == "complete"') [[ -f $3 ]] ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  const harness = path.join(root, "run.sh");
  writeFileSync(harness, `source "$1"
acquire_postgres_operation_lock() { :; }
prepare_postgres_controller_runtime() {
  POSTGRES_CONTROLLER_ROOT=$NOOSPHERE_HOME
  POSTGRES_CONTROLLER_STATE=$NOOSPHERE_HOME/controller-state.json
  POSTGRES_CONTROLLER_SOURCE=$NOOSPHERE_HOME/source.yml
  POSTGRES_CONTROLLER_CANDIDATE=$NOOSPHERE_HOME/candidate.yml
}
reconcile_postgres_controller_before_configuration() { :; }
route_postgres_install_transition() {
  if [[ $existing_switch_required == true ]]; then
    echo controller >> "$FIXTURE_TRACE"
    exit 42
  fi
}
main
`);
  const trace = path.join(root, "trace");
  const sql = path.join(root, "probe.sql");
  writeFileSync(trace, "");
  writeFileSync(sql, "");
  const result = spawnSync("/bin/bash", [harness, backend], {
    cwd: root,
    encoding: "utf8",
    timeout: 15_000,
    env: {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: root,
      TMPDIR: root,
      APP_URL: "http://127.0.0.1:6578",
      NOOSPHERE_HOME: root,
      NOOSPHERE_INSTALL_OPENCLAW: "false",
      NOOSPHERE_INSTALLER_INTEGRATIONS: options.integrations ?? "",
      ...(options.fullAccess === undefined ? {} : { NOOSPHERE_BOOTSTRAP_FULL_ACCESS: options.fullAccess }),
      FIXTURE_TRACE: trace,
      FIXTURE_SQL: sql,
      FIXTURE_PROBE: (options.probe ?? "scoped|f").replace("|", "\n"),
      FIXTURE_DB: options.database ?? "running",
      FIXTURE_APP: options.app ?? "running",
      FIXTURE_VOLUME: options.volume ?? "noosphere_postgres_data",
    },
  });
  assert.ifError(result.error);
  const output = result.stdout + result.stderr;
  for (const key of [bootstrapKey, defaultKey, toolKey]) assert.ok(!output.includes(key));
  return {
    status: result.status,
    output,
    trace: readFileSync(trace, "utf8").trim(),
    sql: readFileSync(sql, "utf8"),
    composeUnchanged: readFileSync(path.join(root, "docker-compose.yml"), "utf8") === sourceCompose,
  };
}

for (const switchRequired of [false, true]) {
  const boundary = switchRequired ? "transition handoff" : "app stop";
  test(`a revoked bootstrap key is rejected before ${boundary}`, (t) => {
    const result = installFixture(t, { switchRequired, probe: "revoked|f" });
    assert.match(result.output, /Bootstrap preflight: the selected credential is revoked/);
    assert.equal(result.status, 1, result.output);
    assert.equal(result.trace, "probe");
    assert.ok(result.composeUnchanged);
  });
}

test("an active scoped bootstrap key can proceed when the selected credentials can be reused", (t) => {
  const result = installFixture(t, { integrations: "openclaw,opencode" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\nstop");
  assert.ok(result.sql.includes(hash(bootstrap)));
  assert.ok(result.sql.includes(`${hash(defaultKey)},${hash(toolKey)}`));
  assert.ok(!result.sql.includes(hash("noo_fixture_unselected")));
  assert.ok(!result.sql.includes(bootstrap));
});

test("a scoped key is rejected before shutdown when an integration key needs provisioning", (t) => {
  const result = installFixture(t, { integrations: "opencode", probe: "scoped|t" });
  assert.match(result.output, /Bootstrap preflight: creating an integration key requires ADMIN and full scope/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("a bootstrap key with the wrong format is rejected when key creation is needed", (t) => {
  const result = installFixture(t, { bootstrapKey: "unusable_fixture_key", probe: "admin|t" });
  assert.match(result.output, /Bootstrap preflight: the selected credential has an unexpected format/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("an explicit full-access request rejects an existing bound ADMIN key before shutdown", (t) => {
  const result = installFixture(t, { fullAccess: "true", probe: "bound-admin|f" });
  assert.match(result.output, /Bootstrap preflight: full access requires an unbound ADMIN key/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});

test("a new key with explicit full access can be provisioned during init", (t) => {
  const result = installFixture(t, { fullAccess: "true", probe: "absent|t" });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "probe\nstop");
});

test("a valid bootstrap key allows the PostgreSQL transition to start after the lookup", (t) => {
  const result = installFixture(t, { switchRequired: true, probe: "admin|t" });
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
  const result = installFixture(t, { database: "absent", app: "absent", switchRequired: true });
  assert.equal(result.status, 42, result.output);
  assert.equal(result.trace, "");
});

test("a malformed database reply stops the run before shutdown", (t) => {
  const result = installFixture(t, { probe: "scoped|f\ntrailing" });
  assert.match(result.output, /Unexpected query result/);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.trace, "probe");
});
