import assert from "node:assert/strict";

// The builder uses the verified local archive. npm requires a portable alias
// for the bundled plugin. qualify.mjs also compares installed bytes to that archive.
export function bindLocalSdkFixture(source, artifact, sdkReference) {
  assert.ok(sdkReference.startsWith("file:/") && sdkReference.endsWith(`/${artifact.archive}`),
    "SDK prototype requires its exact private archive edge");
  const escapedName = artifact.name.replaceAll("/", "\\/");
  const original = ` assert.match(declaredPlugin,/^npm:${escapedName}@/);\n const declaredVersion=declaredPlugin.slice(declaredPlugin.lastIndexOf("@")+1);`;
  assert.equal(source.split(original).length, 2, "SDK fixture oracle drift");
  const versionBinding = ` const declaredVersion=${JSON.stringify(artifact.version)};`;
  const replacement = [
    ` assert.equal(declaredPlugin, ${JSON.stringify(`npm:${artifact.name}@${artifact.version}`)});`, versionBinding,
    ` assert.equal(parent.name, ${JSON.stringify(artifact.name)});`,
    ` assert.equal(parent.dependencies.zod, ${JSON.stringify(artifact.zod)});`,
    ` assert.equal(pluginRequire("zod/package.json").version, ${JSON.stringify(artifact.zod)});`,
    ` assert.equal(parent.dependencies.effect, ${JSON.stringify(artifact.effectAlias)});`,
  ].join("\n");
  return { text: source.replace(original, replacement), versionBinding, replacement };
}
