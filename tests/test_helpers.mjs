import path from "node:path";
import { test as nodeTest } from "node:test";

// Tests run on Node's built-in runner (node:test). This adapter keeps the existing
// test(name, callback) call sites and adds what node:test leaves open by default:
// a finite deadline for every test, so a never-settling async test fails instead
// of stalling the run. A deadline cannot stop a synchronous infinite loop, which
// blocks the event loop itself.
//
// RECIPE_BOOK_TEST_TIMEOUT_MS changes the deadline; "Infinity" turns it off.
const maxTimerMs = 2_147_483_647;
const configuredTimeoutMs = Number(process.env.RECIPE_BOOK_TEST_TIMEOUT_MS);
export const testTimeoutMs =
  configuredTimeoutMs === Infinity || (configuredTimeoutMs > 0 && configuredTimeoutMs <= maxTimerMs)
    ? configuredTimeoutMs
    : 30_000;

// The real timer functions, kept even if a test mocks the globals.
const { setTimeout: startTimer, clearTimeout: stopTimer } = globalThis;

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
    let timedOut = false;
    const onTimeout = () => {
      if (timedOut) return;
      timedOut = true;
      reportTimeout(name);
    };
    noteActivity();
    const started = performance.now();
    const deadline = testTimeoutMs === Infinity ? null : startTimer(onTimeout, testTimeoutMs);
    deadline?.unref();
    let failed = false;
    try {
      return await run(context);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      stopTimer(deadline);
      // A test that stops when its signal aborts settles just before the deadline
      // timer above would fire. node:test also aborts the signal of a test that an
      // uncaught error failed early, so only count an abort near the deadline.
      if (deadline && context.signal.aborted && performance.now() - started >= testTimeoutMs * 0.95) {
        onTimeout();
      } else if (failed || context.signal.aborted) {
        noteFailure(name, "failed");
      }
      noteActivity();
    }
  });
}

let lastFailure = null;
let stalledExit = null;

function reportTimeout(name) {
  // node:test's report of a failure points at this adapter, so name the file.
  console.error(`${testFile}: "${name}" did not finish within ${testTimeoutMs} ms.`);
  noteFailure(name, "timed out");
}

function noteFailure(name, how) {
  lastFailure = `"${name}" ${how}`;
  noteActivity();
}

// A timer or socket that a failed or timed-out test left open would keep this
// file's process alive after its last test and stall the whole run. Once a test
// has failed, end the process with a failure if no test starts, finishes or times
// out for two deadlines: every test ends or times out within one, so the file has
// finished. A process with nothing left open exits on its own first, since this
// timer does not keep it alive. A run with no failures never sets it, so a leak
// from a passing test is not hidden this way.
function noteActivity() {
  if (lastFailure === null || testTimeoutMs === Infinity) return;
  const graceMs = Math.min(2 * testTimeoutMs, maxTimerMs);
  stopTimer(stalledExit);
  stalledExit = startTimer(() => {
    console.error(
      `${testFile}: still running ${graceMs} ms after its last test; ${lastFailure} and may have left a timer or socket open. Stopping it.`
    );
    process.exit(1);
  }, graceMs);
  stalledExit.unref();
}
