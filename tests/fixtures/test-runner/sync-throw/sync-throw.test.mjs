import { test } from "../../../test_helpers.mjs";

test("fixture throws synchronously", () => {
  throw new Error("synchronous fixture failure");
});
