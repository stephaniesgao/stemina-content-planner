import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import http from "node:http";
import { validatePost, dayOwner, episodeNumber } from "../domain.mjs";

const dataDir = mkdtempSync(join(tmpdir(), "stemina-test-"));
let child;
let base;
async function start() {
  const portProbe = createServer();
  await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
  const port = portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(port),
      DISABLE_DAILY_REFRESH: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stderr.on("data", (data) => {
    logs += data;
  });
  await Promise.race([
    new Promise((resolve, reject) => {
      child.stdout.on("data", (data) => {
        if (String(data).includes("listening")) resolve();
      });
      child.on("error", reject);
      child.on("exit", (code) =>
        reject(new Error(`Server exited ${code}: ${logs}`)),
      );
    }),
    new Promise((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Server startup timeout")),
        15000,
      );
      timer.unref();
    }),
  ]);
}
async function stop() {
  if (child && child.exitCode === null) {
    const exit = once(child, "exit");
    child.kill("SIGTERM");
    await exit;
  }
}
after(async () => {
  await stop();
  rmSync(dataDir, { recursive: true, force: true });
});
async function request(path, method = "GET", body, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}
function beginChunked(path, method, body, splitAt) {
  let release;
  let ready;
  const started = new Promise((resolve) => {
    ready = resolve;
  });
  const response = new Promise((resolve, reject) => {
    const bytes = Buffer.from(JSON.stringify(body));
    const req = http.request(
      `${base}${path}`,
      {
        method,
        headers: { "Content-Type": "application/json", Expect: "100-continue" },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (data) => {
          text += data;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode, body: JSON.parse(text) }),
        );
      },
    );
    req.on("error", reject);
    req.on("continue", () => {
      req.write(bytes.subarray(0, splitAt));
      release = () => req.end(bytes.subarray(splitAt));
      ready();
    });
    req.flushHeaders();
  });
  return { response, started, release: () => release() };
}
test("durable post lifecycle, validation, and stale-write protection", async () => {
  await start();
  const initial = await request("/api/posts");
  assert.deepEqual(
    initial.body,
    [],
    "a fresh calendar must contain no example posts",
  );
  const newPost = {
    notes: "",
    hook: "",
    time: "18:00",
    channel: "Instagram",
    format: "Reel",
    pillar: "Everyday Stemina",
    image: "",
    ownerAutomatic: false,
    title: "A real test idea",
    caption: 'A multiline caption\nwith "quotes"',
    owner: "Jasmine",
    date: "2026-11-30",
    status: "Draft",
  };
  delete newPost.id;
  const created = await request("/api/posts", "POST", newPost);
  assert.equal(created.status, 201);
  for (const channel of ["TikTok", "Email"])
    assert.equal(
      (await request("/api/posts", "POST", { ...newPost, channel })).status,
      400,
    );
  const id = created.body.id;
  const emojiPost = { ...newPost, caption: "Made with 🌷 and intention" };
  const split =
    Buffer.from(JSON.stringify(emojiPost)).indexOf(Buffer.from("🌷")) + 1;
  const utf8 = beginChunked("/api/posts", "POST", emojiPost, split);
  await utf8.started;
  // Ensure the partial multibyte character is read before the remaining bytes.
  await new Promise((resolve) => setTimeout(resolve, 25));
  utf8.release();
  const utf8Result = await utf8.response;
  assert.equal(utf8Result.body.caption, emojiPost.caption);
  assert.equal(
    (
      await request(`/api/posts/${utf8Result.body.id}`, "DELETE", null, {
        "If-Match": utf8Result.body.updatedAt,
      })
    ).status,
    200,
  );
  assert.equal(
    (await request("/api/posts", "POST", { ...newPost, date: "2026-02-30" }))
      .status,
    400,
  );
  assert.equal(
    (await request("/api/posts", "POST", { ...newPost, title: "  " })).status,
    400,
  );
  assert.equal(
    (
      await request("/api/posts", "POST", {
        ...newPost,
        status: "Planned",
        date: "",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/api/posts", "POST", {
        ...newPost,
        image: "https://example.com/private",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/api/posts", "POST", newPost, {
        Origin: "https://untrusted.example",
      })
    ).status,
    403,
  );
  const slow = beginChunked(
    `/api/posts/${id}`,
    "PUT",
    { ...created.body, title: "Stale slow save" },
    20,
  );
  await slow.started;
  const changed = await request(`/api/posts/${id}`, "PUT", {
    ...created.body,
    title: "A saved plan",
    status: "Planned",
  });
  assert.equal(changed.status, 200);
  slow.release();
  assert.equal(
    (await slow.response).status,
    409,
    "a request started before another save must recheck after its body finishes",
  );
  assert.equal(
    (await request(`/api/posts/${id}`, "PUT", created.body)).status,
    409,
  );
  assert.equal(
    (
      await request(`/api/posts/${id}`, "DELETE", null, {
        "If-Match": created.body.updatedAt,
      })
    ).status,
    409,
  );
  await stop();
  await start();
  const reloaded = (await request("/api/posts")).body;
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded.find((p) => p.id === id).title, "A saved plan");
  assert.equal(reloaded.find((p) => p.id === id).caption, newPost.caption);
  for (const post of reloaded)
    assert.equal(
      (
        await request(`/api/posts/${post.id}`, "DELETE", null, {
          "If-Match": post.updatedAt,
        })
      ).status,
      200,
    );
  await stop();
  await start();
  assert.equal(
    (await request("/api/posts")).body.length,
    0,
    "restarting must not add any posts",
  );
  assert.equal((await request(`/api/posts/${id}`, "DELETE")).status, 404);
});
test("content-day ownership repeats weekly and leaves Sunday open", () => {
  assert.equal(episodeNumber("2026-11-22"), null);
  assert.equal(episodeNumber("2026-11-29"), 1);
  assert.equal(episodeNumber("2026-12-06"), 2);
  assert.equal(episodeNumber("2027-01-03"), 6);
  assert.equal(episodeNumber("2026-11-30"), null);
  assert.equal(dayOwner("2026-11-30"), "Jasmine");
  assert.equal(dayOwner("2026-12-03"), "Jasmine");
  assert.equal(dayOwner("2026-12-01"), "Ena");
  assert.equal(dayOwner("2026-12-04"), "Ena");
  assert.equal(dayOwner("2026-12-02"), "Stephanie");
  assert.equal(dayOwner("2026-12-05"), "Stephanie");
  assert.equal(dayOwner("2026-12-06"), "");
  assert.equal(dayOwner("2026-12-07"), "Jasmine");
  const base = {
    title: "Manual choice",
    caption: "",
    notes: "",
    hook: "",
    owner: "",
    ownerAutomatic: false,
    date: "2026-11-30",
    time: "18:00",
    channel: "Instagram",
    format: "Reel",
    status: "Idea",
    pillar: "Everyday Stemina",
    image: "",
  };
  assert.equal(validatePost(base).ownerAutomatic, false);
  const { ownerAutomatic, ...legacy } = base;
  assert.equal(
    validatePost({ ...legacy, owner: "Alex" }).ownerAutomatic,
    false,
  );
  assert.equal(
    validatePost({ ...base, ownerAutomatic: true }).ownerAutomatic,
    true,
  );
});
