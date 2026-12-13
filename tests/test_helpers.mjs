import { test as nodeTest } from "node:test";

// Tests run on Node's built-in runner (node:test). This adapter keeps the existing
// test(name, callback) call sites and adds what node:test leaves open by default:
// a finite deadline for every test, so a never-settling async test fails with a
// timeout instead of stalling the run. A timeout cannot stop a synchronous infinite
// loop, which blocks the event loop itself.
const configuredTimeoutMs = Number(process.env.RECIPE_BOOK_TEST_TIMEOUT_MS);
export const testTimeoutMs = configuredTimeoutMs > 0 ? configuredTimeoutMs : 30_000;

const registeredNames = new Set();

export function test(name, run) {
  if (!String(name || "").trim()) {
    throw new Error("Test name is required.");
  }
  if (typeof run !== "function") {
    throw new Error(`Test "${name}" must register a function.`);
  }
  // Each test file runs in its own process, so names must be unique within a file.
  if (registeredNames.has(name)) {
    throw new Error(`Duplicate test name: ${name}`);
  }
  registeredNames.add(name);

  // The callback receives node:test's context; its `signal` aborts on timeout so a
  // test can release timers and other resources it holds.
  return nodeTest(name, { timeout: testTimeoutMs }, run);
}
