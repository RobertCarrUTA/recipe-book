// Runs the node test suite on Node's built-in test runner. This script only
// discovers the files explicitly, so an empty discovery fails instead of passing,
// and hands them to `node --test`, which runs each file in its own process (one
// file at a time, like the former in-process runner), applies the per-test
// deadline set in tests/test_helpers.mjs, and reports failures by test and file.
// One file can also run directly: `node --test tests/<name>.test.mjs`.
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
// Browser tests and runner fixtures are not part of the node suite.
const excludedDirectories = new Set([path.join(rootDir, "tests", "e2e"), path.join(rootDir, "tests", "fixtures")]);

async function collectTestFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirectories.has(absolutePath)) files.push(...await collectTestFiles(absolutePath));
    } else if (/\.test\.mjs$/i.test(entry.name)) {
      files.push(absolutePath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

// Optional directories to search instead of tests/ (used by the runner's own tests).
const roots = process.argv.slice(2).map((dir) => path.resolve(dir));
const testFiles = (await Promise.all((roots.length ? roots : [path.join(rootDir, "tests")]).map(collectTestFiles))).flat();

if (!testFiles.length) {
  console.error(`No test files were found in ${(roots.length ? roots : ["tests/"]).join(", ")}.`);
  process.exit(1);
}

console.log(`Running ${testFiles.length} test files.`);
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "--test-reporter=spec", ...testFiles], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
