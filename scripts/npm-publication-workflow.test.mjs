import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const workflow = fs.readFileSync(new URL("../.github/workflows/npm-publish.yml", import.meta.url), "utf8");
for (const job of ["verify_helper", "verify_openclaw", "verify_opencode", "verify_kilocode", "verify_mcp"]) {
  test(`${job} hands off a packed artifact without publishing credentials`, () => {
    const block = workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  [a-z_]+:\n/)[0];
    assert.ok(block);
    const code = block.split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n");
    assert.match(code, /npm pack --json|pack-adapter\.mjs/);
    if (/npm pack --json/.test(code)) {
      assert.match(code, /npm pack --json --ignore-scripts/, "already-built artifacts must not contaminate JSON with lifecycle stdout");
    }
    assert.doesNotMatch(code, /id-token|NPM_TOKEN|NODE_AUTH_TOKEN/);
    if (job === "verify_helper") {
      assert.ok(code.includes('integrity: ${{ steps.pack.outputs.integrity }}'));
      assert.ok(code.includes('artifact-id: ${{ steps.upload.outputs.artifact-id }}'));
      assert.ok(code.includes('TARBALL: ${{ steps.pack.outputs.filename }}'));
      assert.ok(code.includes('cp -- "$TARBALL" "$RUNNER_TEMP/verified/package.tgz"'));
    } else {
      assert.match(code, /outputs: \*publication-outputs/);
      assert.match(code, /- \*stage\s+- \*upload/);
    }
    assert.doesNotMatch(code, /npm publish/);
  });
}

test("manual dispatch requires the reviewed master commit before checkout", () => {
  const matrix = workflow.split("\n  package-check:\n")[1].split("\n  verify_helper:\n")[0];
  const step = matrix.split("name: Validate manual publication commit")[1].split("\n\n")[0];
  assert.ok(matrix.indexOf(step) < matrix.indexOf("name: Checkout"));
  assert.ok(step.includes("if: github.event_name == 'workflow_dispatch'"));
  assert.ok(step.includes("EXPECTED_SHA: ${{ inputs.expected_sha }}"));
  const run = (ref, expected) => execFileSync("bash", ["-ec", step.split("run: |\n")[1]], {
    env: { GITHUB_REF: ref, GITHUB_SHA: "a".repeat(40), EXPECTED_SHA: expected },
    stdio: "pipe",
  });
  run("refs/heads/master", "a".repeat(40));
  assert.throws(() => run("refs/heads/master", "b".repeat(40)));
  assert.throws(() => run("refs/heads/master", ""));
  assert.throws(() => run("refs/tags/v-openclaw-1.15.5", "a".repeat(40)));
});

test("the handoff preserves exact bytes and rejects missing or ambiguous artifact IDs", () => {
  const stage = workflow.split("name: Stage the verified tarball")[1].split("run: |\n")[1].split("\n\n")[0];
  const guard = workflow.split("name: Require a single artifact ID and GitHub OIDC")[1].split("run: |\n")[1].split("\n\n")[0];
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "noosphere-handoff-"));
  try {
    const env = {
      PATH: process.env.PATH, RUNNER_TEMP: cwd, GITHUB_OUTPUT: path.join(cwd, "outputs"),
      TARBALL: "local fixture.tgz", ACTIONS_ID_TOKEN_REQUEST_URL: "https://example.invalid",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fixture", ARTIFACT_ID: "123",
    };
    const run = (script, overrides = {}) => execFileSync("bash", ["-ec", script], {
      cwd, env: { ...env, ...overrides }, stdio: "pipe",
    });
    fs.writeFileSync(path.join(cwd, "package.json"), '{"version":"1.2.3"}');
    const bytes = Buffer.from([0, 255, 42]);
    fs.writeFileSync(path.join(cwd, env.TARBALL), bytes);
    run(stage);
    assert.deepEqual(fs.readFileSync(path.join(cwd, "verified/package.tgz")), bytes);
    assert.equal(fs.readFileSync(env.GITHUB_OUTPUT, "utf8"), "version=1.2.3\n");
    run(guard);
    for (const id of ["", "0", "1,2", "*"]) assert.throws(() => run(guard, { ARTIFACT_ID: id }));
    assert.throws(() => run(guard, { ACTIONS_ID_TOKEN_REQUEST_TOKEN: "" }));
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});

test("pack receipts stay parseable despite a stdout-writing prepack hook", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "noosphere-pack-receipt-"));
  try {
    fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({
      name: "noosphere-pack-receipt-fixture", version: "0.0.0",
      scripts: { prepack: "node -e \"console.log('lifecycle-stdout-sentinel')\"" },
    }));
    const job = workflow.split("\n  verify_helper:\n")[1]?.split(/\n  [a-z_]+:\n/)[0];
    const command = job.match(/npm pack --json[^>\n]*/)?.[0]?.trim();
    assert.ok(command);
    const contaminated = execFileSync("bash", ["-c", command.replace(" --ignore-scripts", "")], { cwd: directory, encoding: "utf8", env: { ...process.env, npm_config_foreground_scripts: "true" } });
    assert.ok(contaminated.includes("lifecycle-stdout-sentinel"));
    assert.throws(() => JSON.parse(contaminated), SyntaxError, "negative control must reproduce lifecycle stdout corrupting the receipt");
    const output = execFileSync("bash", ["-c", command], { cwd: directory, encoding: "utf8", env: { ...process.env, npm_config_foreground_scripts: "true" } });
    const receipt = JSON.parse(output);
    assert.match((Array.isArray(receipt) ? receipt[0] : Object.values(receipt)[0]).integrity, /^sha512-/);
    assert.ok(!output.includes("lifecycle-stdout-sentinel"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

// Adapter jobs consume pack-adapter's normalized receipt. Only the two
// direct npm pack jobs parse npm's different wire formats themselves.
for (const job of ["verify_helper", "verify_mcp"]) {
  test(`${job} parses both array and keyed-object npm receipts`, () => {
    const block = workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  [a-z_]+:\n/)[0];
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "noosphere-receipt-shape-"));
    try {
      const record = { filename: "fixture.tgz", integrity: "sha512-fixture" };
      for (const shape of [[record], { "fixture.tgz": record }]) {
        const file = path.join(directory, "receipt.json");
        fs.writeFileSync(file, JSON.stringify(shape));
        for (const key of ["filename", "integrity"]) {
          const expression = block.match(new RegExp(`${key}=\\$\\(node -e '([^']+)'`))?.[1];
          assert.ok(expression, `${job} ${key} parser exists`);
          assert.equal(execFileSync(process.execPath, ["-e", expression, file], { encoding: "utf8" }), record[key]);
        }
      }
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });
}

test("OpenClaw checks its bundled helper in the matrix and on the exact publication tarball", () => {
  const matrix = workflow.split("\n  package-check:\n")[1]?.split(/\n  [a-z_]+:\n/)[0];
  const publish = workflow.split("\n  verify_openclaw:\n")[1]?.split(/\n  [a-z_]+:\n/)[0];
  for (const job of [matrix, publish]) {
    const pack = job.indexOf('node ../vendor/toml5-candidate/pack-adapter.mjs "$PWD"');
    const check = job.indexOf("bash ../scripts/test-openclaw-package.sh");
    assert.ok(pack >= 0 && check > pack);
  }
  assert.match(matrix, /if: matrix\.package\.dir == 'openclaw-noosphere-memory'\s+run: bash \.\.\/scripts\/test-openclaw-package\.sh "\$RUNNER_TEMP\/adapter-package\/"\*\.tgz/);
  assert.ok(publish.includes('TARBALL: ${{ steps.pack.outputs.filename }}\n        run: bash ../scripts/test-openclaw-package.sh "$TARBALL"'));
  assert.ok(publish.indexOf("test-openclaw-package.sh") < publish.indexOf("- *stage"));
});

test("the release workflow runs the complete publication contract in package-check", () => {
  const block = workflow.split("\n  package-check:\n")[1]?.split(/\n  [a-z_]+:\n/)[0];
  assert.match(block, /run: npm run npm-publish:check/);
});

// Exercise the actual tag-time policy against each drift, not a second copy of
// its predicate. Symlink unchanged inputs; only the policy and workflow are local.
test("tag-time policy rejects bypassing any of the five publishers", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "noosphere-publication-policy-"));
  try {
    for (const name of fs.readdirSync(root)) {
      if (!["scripts", ".github"].includes(name)) fs.symlinkSync(path.join(root, name), path.join(directory, name));
    }
    fs.mkdirSync(path.join(directory, "scripts"));
    for (const name of fs.readdirSync(path.join(root, "scripts"))) {
      if (name !== "check-package-policies.mjs") fs.symlinkSync(path.join(root, "scripts", name), path.join(directory, "scripts", name));
    }
    fs.copyFileSync(path.join(root, "scripts/check-package-policies.mjs"), path.join(directory, "scripts/check-package-policies.mjs"));
    fs.mkdirSync(path.join(directory, ".github/workflows"), { recursive: true });
    for (const name of fs.readdirSync(path.join(root, ".github/workflows"))) {
      if (name !== "npm-publish.yml") fs.symlinkSync(path.join(root, ".github/workflows", name), path.join(directory, ".github/workflows", name));
    }
    const workflowPath = path.join(directory, ".github/workflows/npm-publish.yml");
    const policyPath = path.join(directory, "scripts/check-package-policies.mjs");
    fs.writeFileSync(workflowPath, workflow);
    execFileSync(process.execPath, [policyPath], { stdio: "pipe" });
    for (const job of ["publish_helper", "publish_openclaw", "publish_opencode", "publish_kilocode", "publish_mcp"]) {
      const start = workflow.indexOf(`\n  ${job}:\n`);
      const endOffset = workflow.slice(start + 1).search(/\n  [a-z_]+:\n/);
      const end = endOffset < 0 ? workflow.length : start + 1 + endOffset;
      const block = workflow.slice(start, end).replace("outputs.artifact-id", "outputs.unverified");
      fs.writeFileSync(workflowPath, workflow.slice(0, start) + block + workflow.slice(end));
      assert.throws(() => execFileSync(process.execPath, [policyPath], { stdio: "pipe" }), (error) => {
        assert.ok(error.stderr.toString().includes(`The ${job} publication must use the shared exact-artifact publisher.`));
        return true;
      });
    }
    function rejects(drift, reason) {
      assert.notEqual(drift, workflow);
      fs.writeFileSync(workflowPath, drift);
      assert.throws(() => execFileSync(process.execPath, [policyPath], { stdio: "pipe" }), reason);
    }
    const authFailure = /must not grant global OIDC access or use fallback credentials/;
    const guardFailure = /Manual publication must require the reviewed commit/;
    rejects(workflow.replace("        shell: bash\n", ""), guardFailure);
    rejects(workflow.replace("Validate manual publication commit\n", "Validate manual publication commit\n        continue-on-error: true\n"), guardFailure);
    rejects(workflow.replace("if: github.event_name == 'workflow_dispatch'", "if: false"), guardFailure);
    rejects(workflow.replace("EXPECTED_SHA: ${{ inputs.expected_sha }}", "EXPECTED_SHA: ${{ github.sha }}"), guardFailure);
    rejects(workflow.replace("exit 1\n          fi", "exit 0\n          fi"), guardFailure);
    rejects(workflow.replace("contents: read", "contents: read\n  id-token: write"), authFailure);
    for (const credential of ["NODE_AUTH_TOKEN: ${{ secrets.OTHER }}", "OTHER: ${{ secrets.NPM_TOKEN }}"]) {
      rejects(workflow.replace("      ARTIFACT_ID:", `      ${credential}\n      ARTIFACT_ID:`), authFailure);
    }
    const readOnly = "    permissions:\n      contents: read";
    rejects(workflow + "\n  extra: &extra\n    permissions: write-all\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo extra\n", /exactly the approved job set/);
    rejects(workflow.replace(readOnly, "    permissions: write-all"), /permissions for package-check/);
    const matrix = workflow.slice(workflow.indexOf("  package-check:\n"), workflow.indexOf("  verify_helper:\n"));
    const indented = matrix.replace(readOnly, readOnly + "\n      id-token: write").replace(/^    /gm, "      ");
    rejects(workflow.replace(matrix, indented), /permissions for package-check/);
    rejects(workflow.replace("      id-token: write", "      id-token: none"), /permissions for publish_helper/);
    for (const key of ["openclaw", "opencode", "kilocode", "mcp"]) {
      const start = workflow.indexOf(`      publish_${key}:\n`);
      const reason = new RegExp(`publish_${key} must be a Boolean input`);
      rejects(workflow.slice(0, start) + workflow.slice(start).replace("type: boolean", "type: string").replace("default: false", 'default: "false"'), reason);
      rejects(workflow.slice(0, start) + workflow.slice(start).replace("default: false", "default: true"), new RegExp(`publish_${key} must default to false`));
    }
    for (const key of ["helper", "openclaw", "opencode", "kilocode", "mcp"]) {
      const start = workflow.indexOf(`\n  verify_${key}:\n`);
      const mutate = (before, after) => workflow.slice(0, start) + workflow.slice(start).replace(before, after);
      const gate = new RegExp(`verify_${key} must require package-check`);
      rejects(mutate("    needs: package-check\n", ""), gate);
      rejects(mutate("github.event_name == 'push' && ", ""), gate);
      rejects(mutate(") ||\n", ") || # literal text\n"), gate);
      rejects(mutate(readOnly, "    permissions: write-all"), /permissions for verify_/);
    }
    for (const drift of [
      workflow.replace("verify registry integrity\n", "verify registry integrity\n        continue-on-error: true\n"),
      workflow.replace("verify registry integrity\n", "verify registry integrity\n        if: false\n"),
      workflow.replace("node-version: 24.24.0", "node-version: 22"),
      workflow.replace("digest-mismatch: error", "digest-mismatch: warn"),
      workflow.replace('bash "$GITHUB_WORKSPACE/scripts/publish-npm-artifact.sh"', "echo skipped"),
    ]) {
      rejects(drift, /Trusted Publishing must download and publish/);
    }
    fs.writeFileSync(workflowPath, workflow + "\n  bypass:\n    steps:\n      - run: npm publish fixture.tgz\n");
    assert.throws(() => execFileSync(process.execPath, [policyPath], { stdio: "pipe" }), (error) => {
      assert.ok(error.stderr.toString().includes("must not bypass the shared artifact publisher with direct npm publish"));
      return true;
    });
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
