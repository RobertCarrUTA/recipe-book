// Runs the node test suite on Node's built-in test runner. This script discovers
// the files itself, so an empty discovery fails instead of passing, and hands the
// exact paths to node:test's run(): Node would read command-line paths as glob
// patterns, which can skip a file whose path contains [ ] or { }. Each file runs
// in its own process, one file at a time like the former in-process runner, with
// the per-test deadline set in tests/test_helpers.mjs.
//
// Usage: node scripts/run-tests.mjs [file or directory ...] (default: tests/)
import fs from "node:fs/promises";
import path from "node:path";
import { finished } from "node:stream/promises";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const testsDir = path.join(rootDir, "tests");
// Browser tests and the runner's own fixtures are not part of the default run.
const excludedDirectories = new Set([path.join(testsDir, "e2e"), path.join(testsDir, "fixtures")]);

async function collectTestFiles(target, excluded) {
  const stats = await fs.stat(target);
  if (!stats.isDirectory()) return [target];

  const files = [];
  for (const entry of await fs.readdir(target, { withFileTypes: true })) {
    const absolutePath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (!excluded.has(absolutePath)) files.push(...(await collectTestFiles(absolutePath, excluded)));
    } else if (/\.test\.mjs$/i.test(entry.name)) {
      files.push(absolutePath);
    }
  }
  return files;
}

const targets = process.argv.slice(2).map((target) => path.resolve(target));
const searches = targets.length
  ? targets.map((target) => collectTestFiles(target, new Set()))
  : [collectTestFiles(testsDir, excludedDirectories)];
const testFiles = (await Promise.all(searches)).flat().sort((a, b) => a.localeCompare(b));

if (!testFiles.length) {
  console.error(`No test files were found in ${targets.length ? targets.join(", ") : "tests/"}.`);
  process.exit(1);
}

// Inside another test run, run() would skip every file and report success.
delete process.env.NODE_TEST_CONTEXT;

const fileSet = new Set(testFiles);
const testNames = new Map();
const filesWithoutTests = [];

function recordResult(data, passed) {
  if (data.nesting !== 0) return;
  // A file reports itself, under its path, only when it registered no tests or
  // failed outside of a test (for example while loading).
  if (fileSet.has(data.name)) {
    if (passed) filesWithoutTests.push(data.name);
    return;
  }
  testNames.set(data.name, (testNames.get(data.name) ?? 0) + 1);
}

console.log(`Running ${testFiles.length} test file${testFiles.length === 1 ? "" : "s"}.`);
const stream = run({ files: testFiles, concurrency: 1 });
stream.on("test:pass", (data) => recordResult(data, true));
stream.on("test:fail", (data) => {
  process.exitCode = 1;
  recordResult(data, false);
});

const reporter = stream.compose(new spec());
reporter.pipe(process.stdout);
await finished(reporter);

const problems = [];
if (filesWithoutTests.length) {
  problems.push(`Registered no tests: ${filesWithoutTests.map((file) => path.relative(rootDir, file)).join(", ")}.`);
}
// Failures are reported by test name, so each name must identify one test.
const duplicates = [...testNames].filter(([, count]) => count > 1).map(([name]) => name);
if (duplicates.length) {
  problems.push(`Test names used in more than one place: ${duplicates.join(", ")}.`);
}
if (!testNames.size && !process.exitCode) {
  problems.push("No tests ran.");
}
for (const problem of problems) console.error(problem);
if (problems.length) process.exitCode = 1;
