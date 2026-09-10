import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const temp = mkdtempSync(join(tmpdir(), "pi-thinking-saver-test-"));
const build = join(temp, "build");
mkdirSync(build, { recursive: true });

function packageRoot(specifier, resolver = require) {
  let directory = dirname(resolver.resolve(specifier));
  while (true) {
    if (existsSync(join(directory, "package.json"))) return directory;
    const parent = dirname(directory);
    if (parent === directory) throw new Error(`Could not locate package root for ${specifier}`);
    directory = parent;
  }
}

function linkPackage(specifier, source, scope) {
  const parent = scope ? join(build, "node_modules", scope) : join(build, "node_modules");
  mkdirSync(parent, { recursive: true });
  const name = scope ? specifier.slice(scope.length + 1) : specifier;
  symlinkSync(source, join(parent, name), "dir");
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? "no status"}`);
}

let succeeded = false;
try {
  const tsc = require.resolve("typescript/bin/tsc");
  run(process.execPath, [
    tsc,
    "-p",
    "tsconfig.json",
    "--noEmit",
    "false",
    "--outDir",
    build,
    "--rewriteRelativeImportExtensions",
  ]);

  // Keep the real version in the build stub: the version-provenance wrapper
  // reads it from package.json at runtime (see version.ts / ui/version.ts).
  const pkgVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version ?? "0.0.0";
  writeFileSync(join(build, "package.json"), JSON.stringify({ type: "module", version: pkgVersion }, null, 2) + "\n");

  // The version-provenance wrapper (`version.ts`) lives at the package root,
  // so tsc infers rootDir=. and nests the compiled modules under
  // build/extensions/. Re-flatten to the historical flat layout the test
  // suites import from, and repoint the single ../version.js cross-boundary
  // import (extensions/reports.ts → package root) accordingly.
  for (const entry of readdirSync(join(build, "extensions"))) {
    const source = join(build, "extensions", entry);
    if (entry.endsWith(".js")) {
      let text = readFileSync(source, "utf8");
      text = text.replaceAll('"../version.js"', '"./version.js"');
      writeFileSync(join(build, entry), text);
    } else {
      cpSync(source, join(build, entry), { recursive: true });
      rmSync(source, { recursive: true, force: true });
    }
  }
  rmSync(join(build, "extensions"), { recursive: true, force: true });

  const piTuiRoot = packageRoot("@earendil-works/pi-tui");
  const typeboxRoot = packageRoot("typebox");
  linkPackage("@earendil-works/pi-tui", piTuiRoot, "@earendil-works");
  linkPackage("typebox", typeboxRoot);

  const suites = ["panel.test.mjs", "soft-compact.test.mjs", "extension.test.mjs", "application.test.mjs", "lineage.test.mjs", "engagement-envelope.test.mjs", "context-v1.test.mjs", "module-boundaries.test.mjs", "parity.test.mjs"];
  for (const suite of [...suites, "concurrent-store-worker.mjs"]) copyFileSync(join(root, "tests", suite), join(build, suite));

  // The architecture suite asserts on authored layering (tsc elides type-only
  // imports), so the TypeScript sources ship alongside the compiled build.
  cpSync(join(root, "extensions"), join(build, "src"), { recursive: true });

  for (const suite of suites) {
    const home = join(temp, `home-${suite.replace(/\W+/g, "-")}`);
    mkdirSync(home, { recursive: true });
    console.log(`\n=== ${suite} ===`);
    run(process.execPath, [join(build, suite)], {
      cwd: build,
      env: { ...process.env, HOME: home },
    });
  }

  succeeded = true;
  console.log("\nAll pi-thinking-saver tests passed.");
} finally {
  if (succeeded || process.env.KEEP_TEST_BUILD !== "1") rmSync(temp, { recursive: true, force: true });
  else console.error(`Test build retained at ${temp}`);
}
