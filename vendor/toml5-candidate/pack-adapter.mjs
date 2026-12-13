// Pack an already-built adapter without changing its source manifest or publishing.
// Usage: node pack-adapter.mjs /absolute/adapter/source /absolute/output/directory
import assert from "node:assert/strict";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { execFile as execFileCallback, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const [sourceArgument, outputArgument] = process.argv.slice(2);
assert.ok(sourceArgument && path.isAbsolute(sourceArgument), "Provide an absolute adapter source directory");
assert.ok(outputArgument && path.isAbsolute(outputArgument), "Provide an absolute output directory");
const source = await fs.realpath(sourceArgument);
assert.ok(outputArgument !== source && !outputArgument.startsWith(`${source}${path.sep}`), "Output must be outside the adapter source directory");
await fs.mkdir(outputArgument, { recursive: true });
const output = await fs.realpath(outputArgument);
assert.ok(output !== source && !output.startsWith(`${source}${path.sep}`), "Output must be outside the adapter source directory");
const temporary = await fs.mkdtemp(path.join(output, ".pack-adapter-"));
const stage = path.join(temporary, "adapter");
const npm = await fs.realpath(process.env.npm_execpath || execFileSync("which", ["npm"], { encoding: "utf8" }).trim());
const manifest = JSON.parse(await fs.readFile(path.join(source, "package.json"), "utf8"));
const openclaw = manifest.name === "@sweetsophia/openclaw-noosphere-memory";
assert.ok(openclaw || [
  "@sweetsophia/opencode-noosphere-memory",
  "@sweetsophia/kilocode-noosphere-memory",
].includes(manifest.name), "Unsupported Noosphere adapter");
const clientName = openclaw ? "@sweetsophia/noosphere-injected-memory" : "@sweetsophia/noosphere-client";
assert.match(manifest.dependencies?.[clientName] ?? "", /^file:/, "Keep the source client dependency local");
assert.deepEqual(manifest.bundledDependencies, [clientName], "Unexpected bundled dependency set");
assert.ok(Array.isArray(manifest.files), "Adapter must declare its shipped files");

async function command(binary, args, cwd) {
  try {
    return (await execFile(binary, args, { cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch (error) {
    throw new Error(`${binary} ${args.join(" ")} failed:\n${error.stderr || error.message}`, { cause: error });
  }
}
async function npmPack(directory, destination) {
  const result = JSON.parse(await command(process.execPath, [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", destination], directory));
  const receipt = Array.isArray(result) ? result[0] : Object.values(result)[0];
  assert.equal(typeof receipt?.filename, "string", "Unexpected npm pack result");
  assert.equal(path.basename(receipt.filename), receipt.filename, "Unexpected archive filename");
  return receipt;
}
const forbidden = (name) => name === "node_modules" || name === ".git" || name === ".env" || name.startsWith(".env.");
async function copyShipped(from, to) {
  if (forbidden(path.basename(from))) return;
  const stat = await fs.lstat(from);
  assert.ok(!stat.isSymbolicLink(), `Shipped adapter path must not be a symlink: ${from}`);
  if (stat.isDirectory()) {
    await fs.mkdir(to, { recursive: true });
    for (const name of await fs.readdir(from)) await copyShipped(path.join(from, name), path.join(to, name));
  } else {
    assert.ok(stat.isFile(), `Unsupported adapter file: ${from}`);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
  }
}
await fs.mkdir(stage);
for (const entry of manifest.files) {
  assert.equal(typeof entry, "string");
  const relative = entry.replace(/^\.\//, "").replace(/\/$/, "");
  assert.ok(relative && relative !== "." && !path.isAbsolute(relative) && !relative.split(/[\\/]/).includes("..") && !/[?*\[\]{}!]/.test(relative), `Expected an explicit shipped path: ${entry}`);
  await copyShipped(path.join(source, relative), path.join(stage, relative));
}
// npm's standard root readme/license metadata, plus the repository's NOTICE.
for (const name of await fs.readdir(source)) {
  if (/^(?:readme|licen[cs]e|copying|notice|authors)(?:\..*)?$/i.test(name)) {
    await copyShipped(path.join(source, name), path.join(stage, name));
  }
}

const installedClient = await fs.realpath(path.join(source, "node_modules", clientName));
const clientManifest = JSON.parse(await fs.readFile(path.join(installedClient, "package.json"), "utf8"));
assert.equal(clientManifest.name, clientName);
if (openclaw) assert.equal(clientManifest.version, manifest.version, "OpenClaw and its bundled helper must ship together");
assert.equal(typeof clientManifest.version, "string");
assert.match(clientManifest.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
// npm decides the client's publishable members; never recursively copy its tree.
const clientReceipt = await npmPack(installedClient, temporary);
const clientArchive = path.join(temporary, clientReceipt.filename);
const members = (await command("tar", ["-tzf", clientArchive], temporary)).trim().split("\n");
assert.ok(members.includes("package/package.json"));
for (const member of members) {
  const parts = member.split("/");
  assert.ok(member.startsWith("package/") && !parts.includes("..") && !parts.some(forbidden), `Unsafe or developer-only client member: ${member}`);
}
const details = await command("tar", ["-tvzf", clientArchive], temporary);
assert.ok(details.trim().split("\n").every((line) => /^[d-]/.test(line)), "Client archive must contain only directories and regular files");
const bundled = path.join(stage, "node_modules", clientName);
await fs.mkdir(bundled, { recursive: true });
await command("tar", ["-xzf", clientArchive, "--strip-components=1", "--no-same-owner", "--no-same-permissions", "-C", bundled], temporary);
manifest.dependencies[clientName] = clientManifest.version;

// Keep the frozen TOML reconstruction byte-compatible. Active releases stage
// the plugin with its matching SDK so npm cannot hoist a second, unpatched SDK.
// The source override only governs the builder. Consumers need real edges.
if (!openclaw && !/^1\.15\.0-noosphere\.toml\.[12]$/.test(manifest.version)) {
  const host = manifest.name === "@sweetsophia/opencode-noosphere-memory" ? "opencode" : "kilocode";
  const scope = host === "opencode" ? "@opencode-ai" : "@kilocode";
  const sdkName = `${scope}/sdk`;
  const pluginName = `${scope}/plugin`;
  const patched = "7.1.2";
  assert.deepEqual(manifest.overrides, { [sdkName]: { "cross-spawn": patched } });
  const installed = (name) => path.join(source, "node_modules", name);
  const readManifest = async (name) => JSON.parse(await fs.readFile(path.join(installed(name), "package.json"), "utf8"));
  const sdk = await readManifest(sdkName);
  const plugin = await readManifest(pluginName);
  assert.equal(sdk.name, sdkName);
  assert.equal(sdk.version, manifest.dependencies[sdkName]);
  assert.deepEqual(sdk.dependencies, { "cross-spawn": "7.0.6" }, "Requalify changed upstream SDK dependencies");
  assert.equal((await readManifest("cross-spawn")).version, patched);
  assert.equal(plugin.name, `@sweetsophia/noosphere-${host}-plugin`);
  const pluginSpec = manifest.dependencies[pluginName];
  // A file: reference is valid only for the private Zod reconstruction's
  // builder. npm ls rejects it after the bundled plugin changes location.
  const pluginAlias = `npm:${plugin.name}@${plugin.version}`;
  const archiveName = `${plugin.name.slice(1).replace("/", "-")}-${plugin.version}.tgz`;
  assert.ok(pluginSpec === pluginAlias || pluginSpec === `file:${path.join(path.dirname(source), archiveName)}`);
  manifest.dependencies[pluginName] = pluginAlias;
  assert.equal(plugin.dependencies[sdkName], sdk.version);
  assert.deepEqual(Object.keys(plugin.dependencies).sort(), [sdkName, "effect", "zod"]);
  assert.match(plugin.dependencies.effect, /^npm:@sweetsophia\/noosphere-effect@/);
  assert.equal(plugin.dependencies.zod, "4.6.7");

  // npm ci needs these non-bundled dependencies in the consumer lock on the
  // first install. Leave the external packages visible to dependency audits.
  manifest.dependencies.effect = plugin.dependencies.effect;
  manifest.dependencies.zod = plugin.dependencies.zod;
  manifest.dependencies["cross-spawn"] = patched;
  delete manifest.overrides;
  sdk.private = true;
  sdk.dependencies["cross-spawn"] = patched;
  for (const [name, pkg] of [[pluginName, plugin], [sdkName, sdk]]) {
    const target = path.join(stage, "node_modules", name);
    assert.deepEqual(pkg.files, ["dist"]);
    assert.equal(pkg.license, "MIT");
    assert.ok((await fs.lstat(installed(name))).isDirectory());
    await copyShipped(path.join(installed(name), "dist"), path.join(target, "dist"));
    await fs.writeFile(path.join(target, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
    await fs.copyFile(path.join(source, "NOTICE"), path.join(target, "LICENSE"));
    manifest.bundledDependencies.push(name);
  }
}
await fs.writeFile(path.join(stage, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
const receipt = await npmPack(stage, temporary);
assert.deepEqual(receipt.bundled?.toSorted(), manifest.bundledDependencies.toSorted(), "Unexpected bundled packages");
const archive = path.join(output, receipt.filename);
await fs.copyFile(path.join(temporary, receipt.filename), archive, constants.COPYFILE_EXCL);
console.log(JSON.stringify({ ...receipt, archive, client: { name: clientName, version: clientManifest.version, integrity: clientReceipt.integrity } }, null, 2));
