import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { test } from "./test_helpers.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));

// Runs scripts/run-tests.mjs (the `npm test` entry point) on one fixture directory
// under tests/fixtures/test-runner, with a short per-test deadline. This process
// is itself a node:test child, so the runner also has to cope with the test
// context it inherits.
function runFixture(name) {
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [path.join(rootDir, "scripts", "run-tests.mjs"), path.join(rootDir, "tests", "fixtures", "test-runner", name)],
    { cwd: rootDir, encoding: "utf8", env: { ...process.env, RECIPE_BOOK_TEST_TIMEOUT_MS: "500" }, timeout: 20_000 }
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}`, elapsed: Date.now() - started };
}

test("the test runner passes a passing file", () => {
  const { status, output } = runFixture("passing");
  assert.equal(status, 0, output);
  assert.match(output, /Running 1 test file\./);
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

test("the test runner fails a never-settling test at its deadline and names its file", () => {
  const { status, output, elapsed } = runFixture("hanging");
  assert.equal(status, 1, output);
  assert.match(output, /test timed out after 500ms/);
  assert.match(output, /hanging\.test\.mjs: "fixture waits forever on a timer" did not finish within 500 ms/);
  assert.match(output, /hanging\.test\.mjs: "fixture waits on its signal" did not finish within 500 ms/);
  // Both tests release what they hold when their signal aborts, so the process
  // exits on its own and the second test still runs after the first times out.
  assert.doesNotMatch(output, /Stopping it/);
  assert.ok(elapsed < 15_000, `took ${elapsed} ms`);
});

test("the test runner stops a file whose timed-out test leaves a timer running and goes on", () => {
  const { status, output, elapsed } = runFixture("leaky");
  assert.equal(status, 1, output);
  assert.match(
    output,
    /a-leaky\.test\.mjs: still running 1000 ms after its last test; "fixture leaks a timer and never settles" timed out and may have left/
  );
  assert.match(output, /✔ fixture after the leak still runs/);
  assert.match(output, /✔ fixture in the next file still runs/);
  assert.ok(elapsed < 15_000, `took ${elapsed} ms`);
});

test("the test runner stops a file whose failed test leaves a timer running and goes on", () => {
  const { status, output, elapsed } = runFixture("leaky-failure");
  assert.equal(status, 1, output);
  assert.match(output, /a-fails\.test\.mjs: still running 1000 ms after its last test; "fixture fails before its cleanup" failed/);
  assert.match(output, /✔ fixture after the failed cleanup still runs/);
  assert.ok(elapsed < 15_000, `took ${elapsed} ms`);
});

test("the test runner does not call an early failure a timeout", () => {
  const { status, output } = runFixture("uncaught");
  assert.equal(status, 1, output);
  assert.match(output, /callback fixture failure/);
  assert.doesNotMatch(output, /did not finish|Stopping it/);
});

test("the test runner keeps a test's deadline when the test mocks the timers", () => {
  const { status, output } = runFixture("mock-timers");
  assert.equal(status, 0, output);
  assert.match(output, /✔ fixture uses mock timers and passes/);
  assert.match(output, /✔ fixture waits 200 ms, part 6/);
  assert.doesNotMatch(output, /did not finish/);
});

test("the test runner runs a file whose path contains glob characters", () => {
  const { status, output } = runFixture("glob-characters");
  assert.equal(status, 1, output);
  assert.match(output, /glob-character fixture ran/);
});

test("the test runner fails when two files use the same test name", () => {
  const { status, output } = runFixture("duplicate-names");
  assert.equal(status, 1, output);
  assert.match(output, /Test names used in more than one place: fixture name used in two files/);
});

test("the test runner fails a test file that registers no tests", () => {
  const { status, output } = runFixture("no-tests");
  assert.equal(status, 1, output);
  assert.match(output, /Registered no tests: .*no-tests\.test\.mjs/);
});

test("the test runner runs a file named twice only once", () => {
  const passing = path.join(rootDir, "tests", "fixtures", "test-runner", "passing", "passing.test.mjs");
  const result = spawnSync(process.execPath, [path.join(rootDir, "scripts", "run-tests.mjs"), passing, passing], {
    cwd: rootDir,
    encoding: "utf8",
    timeout: 20_000
  });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /Running 1 test file\./);
});

test("the test runner fails when it finds no test files", () => {
  const { status, output } = runFixture("empty");
  assert.equal(status, 1, output);
  assert.match(output, /No test files were found/);
});
