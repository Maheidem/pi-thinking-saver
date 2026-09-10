/**
 * pi-thinking-saver tarball-integrity test — the shipped `files` allowlist
 * must cover every runtime module and every relative import must resolve
 * inside it. Pattern adopted from delegate/tests/tarball.test.ts (born from
 * a real 0.6.0 hotfix where a missing `files` entry shipped a package that
 * loaded nowhere fresh while the source tree tested green).
 */
import test from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = "extensions/thinking-saver.ts";
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function walk(dir, prefix) {
  const out = [];
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}${name.name}`;
    if (name.isDirectory()) out.push(...walk(path.join(dir, name.name), `${rel}/`));
    else out.push(rel);
  }
  return out;
}

function shippedFiles() {
  const set = new Set();
  for (const entry of pkg.files ?? []) {
    const abs = path.join(ROOT, entry);
    if (!fs.existsSync(abs)) continue;
    if (entry.endsWith("/")) {
      for (const rel of walk(abs, entry)) set.add(rel);
    } else {
      set.add(entry);
    }
  }
  return set;
}

test("tarball: every source .ts module under extensions/ is in the files allowlist", () => {
  const shipped = shippedFiles();
  const present = walk(path.join(ROOT, "extensions"), "extensions/").filter((f) => f.endsWith(".ts"));
  const missing = present.filter((f) => !shipped.has(f));
  assert.deepEqual(missing, [], `modules absent from the published set: ${missing.join(", ")}`);
});

test("tarball: every relative ./xxx.ts import resolves inside the shipped set", () => {
  const shipped = shippedFiles();
  const unresolved = [];
  for (const entry of shipped) {
    if (!entry.endsWith(".ts")) continue;
    const src = fs.readFileSync(path.join(ROOT, entry), "utf8");
    for (const match of src.matchAll(/from\s+["'](\.\/[^"']+\.ts)["']/g)) {
      const rel = match[1].slice("./".length);
      const dir = path.dirname(entry);
      const resolved = dir === "." ? rel : `${dir}/${rel}`;
      if (!shipped.has(resolved)) unresolved.push(`${entry} → ${match[1]}`);
    }
  }
  assert.deepEqual(unresolved, [], `imports that would break in the published tarball: ${unresolved.join("; ")}`);
});

test("tarball: the pi entry point ships and exists", () => {
  const shipped = shippedFiles();
  assert.ok(shipped.has(ENTRY), `${ENTRY} must ship`);
  assert.ok(fs.existsSync(path.join(ROOT, ENTRY)));
});
