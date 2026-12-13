import path from "node:path";
import { test as nodeTest } from "node:test";

// Tests run on Node's built-in runner (node:test). This adapter keeps the existing
// test(name, callback) call sites and adds what node:test leaves open by default:
// a finite deadline for every test, so a never-settling async test fails instead
// of stalling the run. A deadline cannot stop a synchronous infinite loop, which
// blocks the event loop itself.
const configuredTimeoutMs = Number(process.env.RECIPE_BOOK_TEST_TIMEOUT_MS);
export const testTimeoutMs = configuredTimeoutMs > 0 ? configuredTimeoutMs : 30_000;

// Each test file runs in its own process, started with the file as its script.
const testFile = process.argv[1] ? path.relative(process.cwd(), process.argv[1]) : "the test file";
const registeredNames = new Set();

export function test(name, run) {
  if (!String(name || "").trim()) {
    throw new Error("Test name is required.");
  }
  if (typeof run !== "function") {
    throw new Error(`Test "${name}" must register a function.`);
  }
  if (registeredNames.has(name)) {
    throw new Error(`Duplicate test name: ${name}`);
  }
  registeredNames.add(name);

  // The callback receives node:test's context, whose `signal` aborts at the
  // deadline so a test can release the timers and other handles it holds.
  return nodeTest(name, { timeout: testTimeoutMs }, async (context) => {
    const deadline = setTimeout(() => reportTimeout(name), testTimeoutMs);
    deadline.unref();
    try {
      return await run(context);
    } finally {
      clearTimeout(deadline);
    }
  });
}

function reportTimeout(name) {
  // node:test's report of a failure points at this adapter, so name the file.
  console.error(`${testFile}: "${name}" did not finish within ${testTimeoutMs} ms.`);
  // A timer or socket the test left open would keep this file's process alive and
  // stall the whole run. The test has already failed, so after a grace period end
  // the process with a failure. A process with nothing left open exits on its own
  // first, since this timer does not keep it alive.
  setTimeout(() => {
    console.error(`${testFile}: still running ${testTimeoutMs} ms after "${name}" timed out; stopping it.`);
    process.exit(1);
  }, testTimeoutMs).unref();
}
