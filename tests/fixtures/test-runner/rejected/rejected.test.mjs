import { test } from "../../../test_helpers.mjs";

test("fixture rejects", async () => {
  await Promise.reject(new Error("rejected fixture failure"));
});
