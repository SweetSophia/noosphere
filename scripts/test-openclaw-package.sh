#!/usr/bin/env bash
# Install only the release archive. A warm cache or the checkout's helper
# could hide a missing bundle or an invalid file: dependency.
set -euo pipefail
[[ $# == 1 && -f $1 ]] || { echo 'Expected one OpenClaw tarball' >&2; exit 1; }
archive=$(realpath "$1")
consumer=$(mktemp -d)
trap 'rm -rf "$consumer"' EXIT
cd "$consumer"
export npm_config_cache="$consumer/cache" npm_config_offline=true npm_config_update_notifier=false
printf '%s\n' '{"name":"openclaw-consumer","version":"0.0.0","private":true}' > package.json
npm install --ignore-scripts --no-audit --no-fund "$archive"
npm ls --all
npm ci --ignore-scripts --no-audit --no-fund
npm ls --all
node --input-type=module <<'NODE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = "./node_modules/@sweetsophia/openclaw-noosphere-memory";
const helper = "@sweetsophia/noosphere-injected-memory";
const manifest = (dir) => JSON.parse(readFileSync(dir + "/package.json", "utf8"));
const adapter = manifest(root);
assert.equal(adapter.dependencies[helper], adapter.version);
assert.equal(manifest(root + "/node_modules/" + helper).version, adapter.version);
await import(root + "/dist/tools/article-create.js");
NODE
