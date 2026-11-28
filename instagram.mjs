import { publicInstagramIndex } from "./instagram-browser.mjs";

export const INSTAGRAM_URL = "https://www.instagram.com/stemina.stmn/";

function metaContent(html, property) {
  const tag = html.match(
    new RegExp(
      "<meta\\b[^>]*\\bproperty=([\"\\'])" + property + "\\1[^>]*>",
      "i",
    ),
  )?.[0];
  const value = tag?.match(/\bcontent=(["'])(.*?)\1/s)?.[2];
  return value?.replace(
    /&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi,
    (_, entity) => {
      if (entity[0] === "#")
        return String.fromCodePoint(
          parseInt(
            entity.slice(entity[1].toLowerCase() === "x" ? 2 : 1),
            entity[1].toLowerCase() === "x" ? 16 : 10,
          ),
        );
      return { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" }[
        entity.toLowerCase()
      ];
    },
  );
}

export function parseInstagramMedia(html, indexed) {
  const url = new URL(indexed.url);
  const path = url.pathname.match(
    /^\/(?:stemina\.stmn\/)?(p|reel)\/([\w-]+)\/?$/,
  );
  if (
    url.protocol !== "https:" ||
    url.hostname !== "www.instagram.com" ||
    !path
  )
    throw new Error("Not a verified Instagram post URL.");
  const description = metaContent(html, "og:description");
  const stamp = description?.match(
    /^(?:[\d.,KM]+ likes?(?:, [\d.,KM]+ comments?)? - )?stemina\.stmn on ([A-Za-z]+) (\d{1,2}), (\d{4}):\s*/i,
  );
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const month = months.indexOf(stamp?.[1]);
  if (!stamp || month < 0)
    throw new Error("Instagram did not expose this brand's publication date.");
  const date = new Date(Date.UTC(Number(stamp[3]), month, Number(stamp[2])));
  if (
    date.getUTCFullYear() !== Number(stamp[3]) ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== Number(stamp[2])
  )
    throw new Error("Invalid Instagram publication date.");
  const caption = description
    .slice(stamp.index + stamp[0].length)
    .trim()
    .replace(/^"/, "")
    .replace(/"\.\s*$/, "");
  return {
    id: "instagram-" + path[2],
    title:
      caption
        .split("\n")
        .find((line) => line.trim())
        ?.slice(0, 110) || "Published Instagram post",
    caption,
    date: date.toISOString().slice(0, 10),
    time: "",
    owner: "",
    channel: "Instagram",
    format: indexed.format === "Reel" ? "Reel" : "Post",
    status: "Published",
    permalink: url.href,
    publicViews: /^[\d,.]+[KM]?$/i.test(indexed.views || "")
      ? indexed.views
      : "",
  };
}

export function mergePublishedInstagram(post, previous, checkedAt) {
  return {
    ...post,
    format: previous?.format === "Reel" ? "Reel" : post.format,
    publicViews: post.publicViews || previous?.publicViews || "",
    publicViewsCheckedAt: post.publicViews
      ? checkedAt
      : previous?.publicViewsCheckedAt ||
        (previous?.publicViews ? previous.updatedAt : null),
  };
}

export function mergePublicProfileCounts(snapshot, profileText) {
  // A stale complete profile must retain its original values AND check time.
  if (snapshot.stale) return snapshot;
  const merged = { ...snapshot };
  for (const key of ["followers", "following"]) {
    const match = profileText.match(new RegExp("([\\d,]+) " + key));
    const value = match ? Number(match[1].replaceAll(",", "")) : null;
    if (Number.isSafeInteger(value)) merged[key] = value;
  }
  return merged;
}

export async function fetchPublishedInstagram(
  fallback = [],
  indexer = publicInstagramIndex,
  fetcher = fetch,
) {
  let index;
  let warning = "";
  try {
    index = await indexer();
    warning = index.warning || "";
  } catch {
    if (!fallback.length)
      throw new Error("Instagram did not expose its public grid/Reels.");
    index = { links: fallback.map((link) => ({ ...link, views: "" })) };
    warning =
      "Could not check for new uploads. Refreshing the previously linked posts.";
  }
  const results = await Promise.allSettled(
    index.links.map(async (entry) => {
      // Never request arbitrary addresses returned by a page.
      const url = new URL(entry.url);
      if (
        url.origin !== "https://www.instagram.com" ||
        !/^\/stemina\.stmn\/(p|reel)\/[\w-]+\/$/.test(url.pathname)
      )
        throw new Error("Unexpected Instagram source URL.");
      const response = await fetcher(url, {
        headers: {
          "User-Agent": "Mozilla/5.0",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Instagram post unavailable.");
      return parseInstagramMedia(await response.text(), entry);
    }),
  );
  const media = results
    .filter((r) => r.status === "fulfilled")
    .map((r) => r.value);
  if (!media.length)
    throw new Error("Could not verify any public publication dates.");
  if (media.length !== results.length)
    warning =
      "Some Instagram posts could not be refreshed. Previously linked posts are kept.";
  return {
    media,
    links: index.links,
    warning,
    profileText: index.profileText || "",
  };
}

export function parsePublicInstagram(html) {
  const tag = html.match(
    /<meta\b[^>]*\bproperty=(["'])og:description\1[^>]*>/i,
  )?.[0];
  const description = tag?.match(/\bcontent=(["'])(.*?)\1/s)?.[2];
  const counts = description?.match(
    /([\d.,]+[KM]?) Followers, ([\d.,]+[KM]?) Following, ([\d.,]+[KM]?) Posts\b/i,
  );
  if (!counts) throw new Error("Instagram did not return public counts.");
  const number = (value) => {
    const multiplier = /K$/i.test(value)
      ? 1000
      : /M$/i.test(value)
        ? 1000000
        : 1;
    return Math.round(parseFloat(value.replaceAll(",", "")) * multiplier);
  };
  return {
    followers: number(counts[1]),
    following: number(counts[2]),
    posts: number(counts[3]),
    approximate: counts.slice(1).some((value) => /[KM]$/i.test(value)),
  };
}

export async function fetchPublicInstagram(fetcher = fetch) {
  const response = await fetcher(INSTAGRAM_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Instagram is temporarily unavailable.");
  return {
    ...parsePublicInstagram(await response.text()),
    checkedAt: new Date().toISOString(),
    url: INSTAGRAM_URL,
  };
}

export async function fetchAvailableInstagramCounts(
  previous,
  loader = fetchPublicInstagram,
) {
  try {
    return await loader();
  } catch {
    return {
      followers: null,
      following: null,
      posts: null,
      approximate: false,
      url: INSTAGRAM_URL,
      checkedAt: null,
      ...previous,
      stale: true,
      countsWarning:
        "Some profile counts are unavailable. Published posts can still update.",
    };
  }
}
