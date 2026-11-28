import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePublicInstagram, fetchPublicInstagram } from "../instagram.mjs";

test("public Instagram counts parse exact and abbreviated numbers", () => {
  assert.deepEqual(
    parsePublicInstagram(
      '<meta content="216 Followers, 3 Following, 2 Posts - Stemina" property="og:description">',
    ),
    {
      followers: 216,
      following: 3,
      posts: 2,
      approximate: false,
    },
  );
  assert.deepEqual(
    parsePublicInstagram(
      '<meta property="og:description" content="1.2K Followers, 1,234 Following, 42 Posts - Stemina">',
    ),
    {
      followers: 1200,
      following: 1234,
      posts: 42,
      approximate: true,
    },
  );
});

test("Instagram login or blocked responses never become zero-count analytics", async () => {
  assert.throws(
    () =>
      parsePublicInstagram(
        '<meta property="og:description" content="Log in to Instagram">',
      ),
    /did not return public counts/,
  );
  await assert.rejects(
    fetchPublicInstagram(async () => ({ ok: false })),
    /temporarily unavailable/,
  );
});
