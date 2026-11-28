export const DAY = 24 * 60 * 60 * 1000;
export const RETRY = 30 * 60 * 1000;

export function dailyRefreshDue(snapshot, lastAttempt, now = Date.now()) {
  const sinceAttempt = now - Date.parse(lastAttempt);
  if (
    Number.isFinite(sinceAttempt) &&
    sinceAttempt >= 0 &&
    sinceAttempt < RETRY
  )
    return false;
  if (
    !snapshot ||
    snapshot.mediaWarning ||
    snapshot.countsWarning ||
    snapshot.stale
  )
    return true;
  return [snapshot.checkedAt, snapshot.mediaCheckedAt].some((stamp) => {
    const age = now - Date.parse(stamp);
    return !Number.isFinite(age) || age < 0 || age >= DAY;
  });
}

// The claim persists across restarts and is atomic across overlapping App versions.
export function claimDailyRefresh(db, now = Date.now()) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const cached = db
      .prepare("SELECT value FROM settings WHERE key='instagram_public'")
      .get();
    const attempted = db
      .prepare("SELECT value FROM settings WHERE key='instagram_daily_attempt'")
      .get();
    const due = dailyRefreshDue(
      cached ? JSON.parse(cached.value) : null,
      attempted?.value,
      now,
    );
    if (due)
      db.prepare(
        "INSERT INTO settings(key,value) VALUES('instagram_daily_attempt',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ).run(new Date(now).toISOString());
    db.exec("COMMIT");
    return due;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
