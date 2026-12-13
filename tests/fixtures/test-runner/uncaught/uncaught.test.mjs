import { setTimeout as sleep } from "node:timers/promises";

import { test } from "../../../test_helpers.mjs";

// Fails through an error thrown in a timer callback, well before its deadline.
test("fixture throws in a callback and finishes quickly", async () => {
  setTimeout(() => {
    throw new Error("callback fixture failure");
  }, 1);
  await sleep(50);
});
