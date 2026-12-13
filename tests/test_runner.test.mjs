import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { test } from "./test_helpers.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));

// Runs scripts/run-tests.mjs (the `npm test` entry point) on one fixture directory
// under tests/fixtures/test-runner, with a short per-test deadline.
function runFixture(name) {
  const env = { ...process.env, RECIPE_BOOK_TEST_TIMEOUT_MS: "500" };
  // A nested runner would otherwise report to this test process instead of printing.
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [path.join(rootDir, "scripts", "run-tests.mjs"), path.join(rootDir, "tests", "fixtures", "test-runner", name)],
    { encoding: "utf8", env, timeout: 20_000 }
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}`, elapsed: Date.now() - started };
}

test("the test runner passes a passing file", () => {
  const { status, output } = runFixture("passing");
  assert.equal(status, 0, output);
  assert.match(output, /✔ fixture passes/);
});

test("the test runner fails and names a synchronous throw", () => {
  const { status, output } = runFixture("sync-throw");
  assert.equal(status, 1, output);
  assert.match(output, /✖ fixture throws synchronously/);
  assert.match(output, /sync-throw\.test\.mjs:\d+/);
});

test("the test runner fails and names a rejected promise", () => {
  const { status, output } = runFixture("rejected");
  assert.equal(status, 1, output);
  assert.match(output, /✖ fixture rejects/);
  assert.match(output, /rejected fixture failure/);
});

test("the test runner fails and names a file that cannot load", () => {
  const { status, output } = runFixture("import-error");
  assert.equal(status, 1, output);
  assert.match(output, /fixture failed while loading/);
  assert.match(output, /✖ .*import-error\.test\.mjs/);
});

test("the test runner fails a never-settling test at its deadline and lets it release its timer", () => {
  const { status, output, elapsed } = runFixture("hanging");
  assert.equal(status, 1, output);
  assert.match(output, /test timed out after 500ms/);
  // The process exits on its own once the test clears its timer on abort.
  assert.ok(elapsed < 15_000, `took ${elapsed} ms`);
});

test("the test runner fails when it finds no test files", () => {
  const { status, output } = runFixture("empty");
  assert.equal(status, 1, output);
  assert.match(output, /No test files were found/);
});
