import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseInstagramMedia,
  fetchPublishedInstagram,
  fetchAvailableInstagramCounts,
  mergePublishedInstagram,
  mergePublicProfileCounts,
} from "../instagram.mjs";

test("a stale profile never mixes new browser counts with its old check time", () => {
  const old = {
    followers: 216,
    following: 3,
    posts: 2,
    checkedAt: "2026-11-27T00:00:00Z",
    stale: true,
  };
  const retained = mergePublicProfileCounts(old, "222 followers 3 following");
  assert.equal(retained.followers, 216);
  assert.equal(retained.checkedAt, old.checkedAt);
  const current = mergePublicProfileCounts(
    { ...old, stale: false, checkedAt: "2026-11-28T00:00:00Z" },
    "222 followers 3 following",
  );
  assert.equal(current.followers, 222);
  assert.equal(current.checkedAt, "2026-11-28T00:00:00Z");
});

test("missing profile analytics gives unavailable values without rejecting publication refresh", async () => {
  const counts = await fetchAvailableInstagramCounts(null, async () => {
    throw Error("No counts");
  });
  assert.equal(counts.followers, null);
  assert.equal(counts.checkedAt, null);
  assert.match(counts.countsWarning, /Published posts can still update/);
  const saved = await fetchAvailableInstagramCounts(
    { followers: 222, checkedAt: "2026-11-28T00:00:00Z" },
    async () => {
      throw Error("Blocked");
    },
  );
  assert.equal(saved.followers, 222);
  assert.equal(saved.checkedAt, "2026-11-28T00:00:00Z");
});

const entry = {
  url: "https://www.instagram.com/stemina.stmn/reel/ExampleCode/",
  format: "Reel",
  views: "4,630",
};

test("missing public views retain the last verified count and its original freshness", () => {
  const previous = {
    publicViews: "4,630",
    format: "Reel",
    updatedAt: "2026-11-27T12:00:00Z",
  };
  const merged = mergePublishedInstagram(
    { title: "Edited caption", format: "Post", publicViews: "" },
    previous,
    "2026-11-28T12:00:00Z",
  );
  assert.equal(merged.publicViews, "4,630");
  assert.equal(merged.publicViewsCheckedAt, previous.updatedAt);
  assert.equal(merged.format, "Reel");
  assert.equal(merged.title, "Edited caption");
  const fresh = mergePublishedInstagram(
    { ...merged, publicViews: "0" },
    merged,
    "2026-11-29T12:00:00Z",
  );
  assert.equal(fresh.publicViews, "0");
  assert.equal(fresh.publicViewsCheckedAt, "2026-11-29T12:00:00Z");
});

test("every discovered Reel is imported even after more than 24 grid entries", async () => {
  const links = Array.from({ length: 26 }, (_, i) => ({
    ...entry,
    url: "https://www.instagram.com/stemina.stmn/reel/Clip" + i + "/",
  }));
  const result = await fetchPublishedInstagram(
    [],
    async () => ({ links }),
    async () => ({ ok: true, text: async () => html() }),
  );
  assert.equal(result.media.length, 26);
  assert(result.media.some((p) => p.id === "instagram-Clip25"));
  assert.equal(result.warning, "");
});
const html = (date = "November 23, 2026", owner = "stemina.stmn") =>
  '<meta property="og:description" content="206 likes, 48 comments - ' +
  owner +
  " on " +
  date +
  ': &quot;Hi, we’re Stemina!\nFirst &amp; real intro.&quot;. ">';

test("published Reels use Instagram's real date, caption and link without inventing a time or person", () => {
  const post = parseInstagramMedia(html(), entry);
  assert.equal(post.date, "2026-11-23");
  assert.equal(post.status, "Published");
  assert.equal(post.caption, "Hi, we’re Stemina!\nFirst & real intro.");
  assert.equal(post.title, "Hi, we’re Stemina!");
  assert.equal(post.permalink, entry.url);
  assert.equal(post.time, "");
  assert.equal(post.owner, "");
  assert.equal(post.publicViews, "4,630");
});

test("foreign authors, invalid dates, login pages and foreign source URLs are never imported", () => {
  assert.throws(() =>
    parseInstagramMedia(html("November 23, 2026", "another.brand"), entry),
  );
  assert.throws(() => parseInstagramMedia(html("February 31, 2026"), entry));
  assert.throws(() => parseInstagramMedia("<h1>Log in</h1>", entry));
  assert.throws(() =>
    parseInstagramMedia(html(), {
      ...entry,
      url: "https://evil.example/reel/a/",
    }),
  );
  assert.throws(() =>
    parseInstagramMedia(
      html("November 23, 2026", "other on November 1, 2026: stemina.stmn"),
      entry,
    ),
  );
});

test("an unavailable public index refreshes previously verified links and reports discovery failure", async () => {
  const result = await fetchPublishedInstagram(
    [entry],
    async () => {
      throw Error("Blocked");
    },
    async () => ({ ok: true, text: async () => html() }),
  );
  assert.equal(result.media.length, 1);
  assert.match(result.warning, /new uploads/);
  assert.equal(result.media[0].publicViews, "");
  assert.equal(result.media[0].date, "2026-11-23");
});

test("partial Instagram failures retain verified results, and no successful dates is an error rather than an empty import", async () => {
  let requests = 0;
  const result = await fetchPublishedInstagram(
    [],
    async () => ({
      links: [entry, { ...entry, url: "https://evil.example/p/unknown/" }],
    }),
    async () => {
      requests++;
      return { ok: true, text: async () => html() };
    },
  );
  assert.equal(requests, 1);
  assert.equal(result.media.length, 1);
  assert.match(result.warning, /Previously linked posts are kept/);
  await assert.rejects(
    fetchPublishedInstagram(
      [],
      async () => ({ links: [entry] }),
      async () => ({ ok: false }),
    ),
    /publication dates/,
  );
});
