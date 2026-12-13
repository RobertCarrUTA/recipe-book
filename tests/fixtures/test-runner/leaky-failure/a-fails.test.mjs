import assert from "node:assert/strict";

import { test } from "../../../test_helpers.mjs";

// Fails before it clears its timer, which then keeps the process alive.
test("fixture fails before its cleanup", () => {
  const timer = setInterval(() => {}, 1000);
  assert.equal(1, 2);
  clearInterval(timer);
});
