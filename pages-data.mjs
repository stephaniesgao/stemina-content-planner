export function createPagesApi(base = "/", fetcher = fetch, now = Date.now) {
  let snapshot, loadedAt = 0, pending;
  return async (path, options = {}) => {
    if (options.method && options.method !== "GET") {
      const error = new Error("Published Instagram posts are read-only.");
      error.status = 405;
      throw error;
    }
    if (!snapshot || path.includes("refresh=1") || now() - loadedAt >= 60_000) {
      if (!pending) pending = fetcher(base + "data/instagram.json?t=" + now(), {cache:"no-store"})
        .then(async response => {
          if (!response.ok) throw new Error("Could not load the latest update. Please try again.");
          const data = await response.json();
          if (!Array.isArray(data.posts) || !data.instagram) throw new Error("The published update is incomplete.");
          snapshot = data; loadedAt = now();
        }).finally(() => { pending = null; });
      await pending;
    }
    if (path === "/posts") return snapshot.posts;
    if (path.startsWith("/instagram")) return snapshot.instagram;
    throw new Error("This page only reads published Instagram content.");
  };
}
