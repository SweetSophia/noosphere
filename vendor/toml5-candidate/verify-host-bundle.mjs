import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

// Verify the physical consumer tree after npm ci. npm audit alone cannot prove
// which copy the SDK imports, or that its own manifest carries the repair.
export async function verifyHostBundle(consumer, name, lock) {
  const scope = name === "@sweetsophia/opencode-noosphere-memory" ? "@opencode-ai" : "@kilocode";
  const pluginName = `${scope}/plugin`;
  const sdkName = `${scope}/sdk`;
  const base = `node_modules/${name}`;
  const read = async (dir) => JSON.parse(await readFile(path.join(consumer, dir, "package.json"), "utf8"));
  const adapter = await read(base);
  assert.equal(adapter.name, name);
  assert.equal(adapter.overrides, undefined);
  assert.deepEqual(adapter.bundledDependencies, ["@sweetsophia/noosphere-client", pluginName, sdkName]);
  const pluginDir = `${base}/node_modules/${pluginName}`;
  const sdkDir = `${base}/node_modules/${sdkName}`;
  const plugin = await read(pluginDir);
  const sdk = await read(sdkDir);
  assert.equal(lock.packages[pluginDir]?.inBundle, true);
  assert.equal(lock.packages[sdkDir]?.inBundle, true);
  assert.equal(sdk.name, sdkName);
  assert.equal(sdk.private, true);
  assert.equal(sdk.version, adapter.dependencies[sdkName]);
  assert.equal(sdk.version, plugin.dependencies[sdkName]);
  assert.equal(sdk.dependencies["cross-spawn"], "7.1.2");
  assert.equal(adapter.dependencies["cross-spawn"], "7.1.2");
  assert.equal(adapter.dependencies.effect, plugin.dependencies.effect);
  assert.equal(adapter.dependencies.zod, plugin.dependencies.zod);
  const sdkRequire = createRequire(path.join(consumer, sdkDir, "dist/server.js"));
  assert.equal(sdkRequire("cross-spawn/package.json").version, "7.1.2");
  assert.equal(lock.packages["node_modules/cross-spawn"]?.version, "7.1.2");
  for (const [location, entry] of Object.entries(lock.packages)) {
    if (location.endsWith("node_modules/cross-spawn")) {
      assert.equal(entry.version, "7.1.2", `Unexpected cross-spawn at ${location}`);
    }
    if (location.endsWith(`node_modules/${sdkName}`) || location.endsWith(`node_modules/${pluginName}`)) {
      assert.ok([pluginDir, sdkDir].includes(location) && entry.inBundle, `Unexpected host dependency at ${location}`);
    }
  }
  // Never map the bare module name. TypeScript must resolve the adapter's own
  // imports through normal NodeNext package exports. Only the independent
  // fixture contract gets a private path to the bundled host declarations.
  const fixture = path.join(consumer, "consumer.ts");
  const source = await readFile(fixture, "utf8");
  const hostImport = `from "${pluginName}"`;
  assert.equal(source.split(hostImport).length, 2, "Expected one independent host contract import");
  await writeFile(path.join(consumer, "bundled-consumer.ts"), source.replace(hostImport, 'from "fixture-host-contract"'));
  await writeFile(path.join(consumer, "tsconfig.json"), JSON.stringify({
    compilerOptions: { paths: { "fixture-host-contract": [`./${pluginDir}/${plugin.exports["."].types}`] } },
    files: ["bundled-consumer.ts"],
  }));
}
