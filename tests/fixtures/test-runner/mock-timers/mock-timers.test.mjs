import { setTimeout as sleep } from "node:timers/promises";

import { test } from "../../../test_helpers.mjs";

// Mocks the global timers while it runs; its deadline must still be cleared.
test("fixture uses mock timers and passes", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
});

// With a 500 ms deadline, these keep the file running for more than two deadlines
// after the mocked test, each staying under its own deadline.
for (let index = 1; index <= 4; index += 1) {
  test(`fixture waits 300 ms, part ${index}`, async () => {
    await sleep(300);
  });
}
