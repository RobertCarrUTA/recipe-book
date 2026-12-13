import { test } from "../../../test_helpers.mjs";

// Never settles while a timer keeps the process alive; the deadline must fail it,
// and the abort signal lets the test release its timer so the process can exit.
test("fixture waits forever on a timer", async (t) => {
  await new Promise(() => {
    const timer = setInterval(() => {}, 1000);
    t.signal.addEventListener("abort", () => clearInterval(timer));
  });
});
