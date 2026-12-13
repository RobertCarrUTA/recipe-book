import { test } from "../../../../test_helpers.mjs";

test("fixture in a path with glob characters fails", () => {
  throw new Error("glob-character fixture ran");
});
