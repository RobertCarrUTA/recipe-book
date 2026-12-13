import { test } from "../../../test_helpers.mjs";

// Never settles and ignores its abort signal, so its timer keeps the process
// alive after the deadline; the run must still end and go on to the next file.
test("fixture leaks a timer and never settles", async () => {
  await new Promise(() => {
    setInterval(() => {}, 1000);
  });
});

test("fixture after the leak still runs", () => {});
