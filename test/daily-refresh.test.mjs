import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DAY,
  RETRY,
  dailyRefreshDue,
  claimDailyRefresh,
} from "../daily-refresh.mjs";

test("daily refresh catches missing data, becomes due after 24h, and backs off after failure", () => {
  const now = Date.UTC(2026, 10, 28);
  const iso = new Date(now).toISOString();
  const snapshot = { checkedAt: iso, mediaCheckedAt: iso };
  assert.equal(dailyRefreshDue(snapshot, null, now + DAY - 1), false);
  assert.equal(dailyRefreshDue(snapshot, null, now + DAY), true);
  assert.equal(dailyRefreshDue(null, null, now), true);
  assert.equal(
    dailyRefreshDue({ ...snapshot, mediaWarning: "Unavailable" }, null, now),
    true,
  );
  assert.equal(dailyRefreshDue(null, iso, now + RETRY - 1), false);
  assert.equal(dailyRefreshDue(null, iso, now + RETRY), true);
});

test("automatic refresh claim survives restart and stops overlapping workers from repeating a scrape", () => {
  const dir = mkdtempSync(join(tmpdir(), "stemina-daily-"));
  const path = join(dir, "job.sqlite");
  let db;
  try {
    db = new DatabaseSync(path);
    db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
    const now = Date.UTC(2026, 10, 28);
    assert.equal(claimDailyRefresh(db, now), true);
    db.close();
    db = new DatabaseSync(path);
    assert.equal(claimDailyRefresh(db, now + 60_000), false);
    assert.equal(claimDailyRefresh(db, now + RETRY), true);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
