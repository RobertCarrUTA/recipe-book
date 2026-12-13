import { afterEach, expect, it } from "vitest";
import { getBackupFileName } from "./Settings";

const originalZone = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalZone;
});

it("names a backup with the local date, not the UTC date", () => {
  process.env.TZ = "America/Chicago";
  // 7:30 PM in Chicago on December 13 is already December 14 in UTC.
  const evening = new Date("2026-12-14T01:30:00Z");
  expect(evening.toISOString().slice(0, 10)).toBe("2026-12-14");
  expect(getBackupFileName(evening)).toBe("recipe-book-backup-2026-12-13.json");
});
