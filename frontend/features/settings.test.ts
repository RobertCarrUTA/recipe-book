import { afterEach, expect, it } from "vitest";
import { getBackupFileName } from "./Settings";

const originalZone = process.env.TZ;
afterEach(() => {
  // Assigning undefined would set the zone named "undefined" (UTC).
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
});

it("names a backup with the local date, not the UTC date", () => {
  process.env.TZ = "America/Chicago";
  // 7:30 PM in Chicago on December 13 is already December 14 in UTC.
  const evening = new Date("2026-12-14T01:30:00Z");
  // The zone switch took effect: locally it is still December 13.
  expect(evening.getDate()).toBe(13);
  expect(evening.toISOString().slice(0, 10)).toBe("2026-12-14");
  expect(getBackupFileName(evening)).toBe("recipe-book-backup-2026-12-13.json");
});
