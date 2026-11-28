import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { resolve, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { validatePost } from "./domain.mjs";
import { claimDailyRefresh, DAY } from "./daily-refresh.mjs";
import {
  fetchAvailableInstagramCounts,
  fetchPublishedInstagram,
  mergePublishedInstagram,
  mergePublicProfileCounts,
} from "./instagram.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(process.env.DATA_DIR || resolve(root, "data"));
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(resolve(dataDir, "planner.sqlite"));
db.exec(
  "PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
);
const insert = db.prepare(
  "INSERT INTO posts (id, body, updated_at) VALUES (?, ?, ?)",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS instagram_posts (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL)",
);
const decode = (row) =>
  row
    ? { ...JSON.parse(row.body), id: row.id, updatedAt: row.updated_at }
    : null;
let instagramRequest;
let instagramFailure;
let instagramAttempt = 0;
async function instagramCounts(manual = false) {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'instagram_public'")
    .get();
  const cached = row ? JSON.parse(row.value) : null;
  if (
    cached?.mediaAttemptAt &&
    Date.now() - Date.parse(cached.mediaAttemptAt) <
      (manual ? 15 * 60 * 1000 : DAY)
  )
    return cached;
  if (instagramFailure && Date.now() - instagramAttempt < 60 * 1000) {
    if (cached) return { ...cached, stale: true };
    throw instagramFailure;
  }
  if (!instagramRequest) {
    instagramAttempt = Date.now();
    instagramRequest = fetchAvailableInstagramCounts(cached)
      .then(async (snapshot) => {
        const previousIndex = db
          .prepare("SELECT value FROM settings WHERE key='instagram_index'")
          .get();
        snapshot.mediaAttemptAt = new Date().toISOString();
        snapshot.mediaCheckedAt = cached?.mediaCheckedAt || null;
        try {
          const publication = await fetchPublishedInstagram(
            previousIndex ? JSON.parse(previousIndex.value) : [],
          );
          const upsert = db.prepare(
            "INSERT INTO instagram_posts (id,body,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at",
          );
          db.exec("BEGIN IMMEDIATE");
          try {
            const previousMedia = db.prepare(
              "SELECT * FROM instagram_posts WHERE id=?",
            );
            for (const post of publication.media) {
              const preserved = mergePublishedInstagram(
                post,
                decode(previousMedia.get(post.id)),
                snapshot.mediaAttemptAt,
              );
              upsert.run(
                post.id,
                JSON.stringify(preserved),
                snapshot.mediaAttemptAt,
              );
            }
            db.prepare(
              "INSERT INTO settings(key,value) VALUES('instagram_index',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            ).run(JSON.stringify(publication.links));
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
          snapshot.mediaCheckedAt = snapshot.mediaAttemptAt;
          snapshot.mediaWarning = publication.warning;
          snapshot = mergePublicProfileCounts(
            snapshot,
            publication.profileText,
          );
        } catch {
          snapshot.mediaWarning =
            "Could not refresh published posts. Previously linked posts are kept.";
        }
        snapshot.linkedReels = db
          .prepare(
            "SELECT COUNT(*) AS count FROM instagram_posts WHERE json_extract(body,'$.format')='Reel'",
          )
          .get().count;
        db.prepare(
          "INSERT INTO settings (key, value) VALUES ('instagram_public', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(JSON.stringify(snapshot));
        instagramFailure = null;
        return snapshot;
      })
      .catch((error) => {
        instagramFailure = error;
        if (cached) return { ...cached, stale: true };
        throw error;
      })
      .finally(() => {
        instagramRequest = null;
      });
  }
  return instagramRequest;
}
const json = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 40_000) throw new Error("Post is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Invalid JSON");
  }
}
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      // The deployed app is private to the organization through Devin's authenticated proxy.
      // Reject cross-origin writes; no API credentials or integrations are exposed to clients.
      if (!["GET", "HEAD"].includes(req.method) && req.headers.origin) {
        const forwardedHost = req.headers["x-forwarded-host"];
        const allowedHosts = [
          req.headers.host,
          ...(typeof forwardedHost === "string"
            ? forwardedHost.split(",").map((v) => v.trim())
            : []),
        ];
        if (!allowedHosts.includes(new URL(req.headers.origin).host))
          return json(res, 403, { error: "Cross-origin request denied" });
      }
      if (url.pathname === "/api/health" && req.method === "GET")
        return json(res, 200, { ok: true });
      if (url.pathname === "/api/instagram" && req.method === "GET") {
        try {
          return json(
            res,
            200,
            await instagramCounts(url.searchParams.get("refresh") === "1"),
          );
        } catch {
          return json(res, 502, {
            error: "Could not load Instagram's public counts. Try again later.",
          });
        }
      }
      if (url.pathname === "/api/posts" && req.method === "GET")
        return json(
          res,
          200,
          db
            .prepare(
              "SELECT * FROM posts UNION ALL SELECT * FROM instagram_posts ORDER BY updated_at DESC, id",
            )
            .all()
            .map(decode),
        );
      if (url.pathname === "/api/posts" && req.method === "POST") {
        const post = validatePost(await readJson(req));
        const id = randomUUID();
        insert.run(id, JSON.stringify(post), new Date().toISOString());
        return json(
          res,
          201,
          decode(db.prepare("SELECT * FROM posts WHERE id = ?").get(id)),
        );
      }
      const match = url.pathname.match(/^\/api\/posts\/([a-f0-9-]+)$/);
      if (match) {
        const previous = db
          .prepare("SELECT * FROM posts WHERE id = ?")
          .get(match[1]);
        if (!previous) return json(res, 404, { error: "Post not found" });
        if (req.method === "PUT") {
          const body = await readJson(req);
          const post = validatePost(body);
          const current = db
            .prepare("SELECT * FROM posts WHERE id = ?")
            .get(match[1]);
          if (!current || body.updatedAt !== current.updated_at)
            return json(res, 409, {
              error:
                "This post changed in another window. Close and reopen it to get the latest version.",
            });
          const revision = new Date(
            Math.max(Date.now(), Date.parse(current.updated_at) + 1),
          ).toISOString();
          const result = db
            .prepare(
              "UPDATE posts SET body = ?, updated_at = ? WHERE id = ? AND updated_at = ?",
            )
            .run(JSON.stringify(post), revision, match[1], body.updatedAt);
          if (!result.changes)
            return json(res, 409, {
              error:
                "This post changed in another window. Reopen it before saving.",
            });
          return json(
            res,
            200,
            decode(
              db.prepare("SELECT * FROM posts WHERE id = ?").get(match[1]),
            ),
          );
        }
        if (req.method === "DELETE") {
          if (req.headers["if-match"] !== previous.updated_at)
            return json(res, 409, {
              error:
                "This post changed in another window. Refresh before deleting.",
            });
          db.prepare("DELETE FROM posts WHERE id = ?").run(match[1]);
          return json(res, 200, { ok: true });
        }
      }
      return json(res, 404, { error: "Not found" });
    }
    if (!["GET", "HEAD"].includes(req.method))
      return json(res, 405, { error: "Method not allowed" });
    const dist = resolve(root, "dist");
    let file = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(dist + sep) && file !== dist)
      return json(res, 403, { error: "Forbidden" });
    if (!existsSync(file) || !statSync(file).isFile()) {
      if (extname(url.pathname)) return json(res, 404, { error: "Not found" });
      file = resolve(dist, "index.html");
    }
    if (!existsSync(file))
      return json(res, 503, {
        error: "Build the planner with npm run build first",
      });
    res.writeHead(200, {
      "Content-Type": `${mime[extname(file)] || "application/octet-stream"}${[".html", ".js", ".css"].includes(extname(file)) ? "; charset=utf-8" : ""}`,
      "Cache-Control": file.endsWith(".html")
        ? "no-cache"
        : "public, max-age=3600",
    });
    res.end(req.method === "HEAD" ? undefined : readFileSync(file));
  } catch (err) {
    if (res.headersSent) return res.end();
    json(res, 400, { error: err.message || "Unable to save your changes" });
  }
});
const port = Number(process.env.PORT || 3101);
async function runDailyRefresh() {
  try {
    if (claimDailyRefresh(db)) await instagramCounts(true);
  } catch (error) {
    console.error("Daily Instagram refresh unavailable:", error.message);
  }
}
let dailyTimer;
if (process.env.DISABLE_DAILY_REFRESH !== "1") {
  runDailyRefresh();
  dailyTimer = setInterval(runDailyRefresh, 60_000);
  dailyTimer.unref();
}
server.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log(`Stemina content studio listening on ${port}`),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () =>
    server.close(() => {
      clearInterval(dailyTimer);
      db.close();
      process.exit(0);
    }),
  );
