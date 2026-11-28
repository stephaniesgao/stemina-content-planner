// Reads the brand's logged-out public grid/Reels in disposable background tabs.
// No login is performed and cookies are never read. Imported metadata is also
// verified independently by anonymous HTTP requests before it is stored.
export async function publicInstagramIndex() {
  const base = process.env.BROWSER_CDP_URL || "http://127.0.0.1:29229";
  const version = await (
    await fetch(base + "/json/version", {
      signal: AbortSignal.timeout(5000),
    })
  ).json();
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  let sequence = 0;
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Public Instagram browser timed out."));
      }, 20000);
      pending.set(id, { resolve, reject, timer });
      socket.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  socket.addEventListener("close", () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error("Public Instagram browser disconnected."));
    }
    pending.clear();
  });
  const targets = [];
  let context;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Public browser unavailable."));
        socket.close();
      }, 5000);
      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error("Public browser unavailable."));
        },
        { once: true },
      );
    });
    context = (
      await send("Target.createBrowserContext", { disposeOnDetach: true })
    ).browserContextId;
    const readPage = async (suffix) => {
      const target = await send("Target.createTarget", {
        url: "about:blank",
        browserContextId: context,
        background: true,
      });
      targets.push(target.targetId);
      const { sessionId } = await send("Target.attachToTarget", {
        targetId: target.targetId,
        flatten: true,
      });
      await send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false },
        sessionId,
      );
      await send(
        "Emulation.setFocusEmulationEnabled",
        { enabled: true },
        sessionId,
      );
      await send(
        "Page.navigate",
        { url: "https://www.instagram.com/stemina.stmn/" + suffix },
        sessionId,
      );
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try {
          const response = await send(
            "Runtime.evaluate",
            {
              expression: `(()=>{const close=document.querySelector('svg[aria-label="Close"]');close?.closest('[role="button"],button')?.click();return JSON.stringify({text:document.body?.innerText?.slice(0,2500)||"",links:[...document.querySelectorAll('a[href]')].map(a=>({url:a.href,views:a.innerText.trim()})).filter(a=>{const path=new URL(a.url).pathname;return path.includes('/reel/')||path.includes('/p/')}).slice(0,20)})})()`,
              returnByValue: true,
            },
            sessionId,
          );
          const page = JSON.parse(response.result.value);
          if (
            page.links.length &&
            page.text.includes("Log In") &&
            page.text.includes("Sign Up")
          )
            return page;
        } catch {
          /* Navigation may replace the initial document. */
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      throw new Error(
        "Instagram did not expose the logged-out public " +
          (suffix ? "Reels" : "grid") +
          ".",
      );
    };
    const results = await Promise.allSettled(["", "reels/"].map(readPage));
    const pages = results
      .filter((r) => r.status === "fulfilled")
      .map((r) => r.value);
    if (!pages.length)
      throw new Error("Instagram did not expose a logged-out public index.");
    const media = new Map();
    for (const page of pages)
      for (const link of page.links) {
        const url = new URL(link.url);
        const match = url.pathname.match(
          /^\/(?:stemina\.stmn\/)?(p|reel)\/([\w-]+)\/?$/,
        );
        if (url.hostname !== "www.instagram.com" || !match) continue;
        const entry = {
          code: match[2],
          url:
            "https://www.instagram.com/stemina.stmn/" +
            match[1] +
            "/" +
            match[2] +
            "/",
          format: match[1] === "reel" ? "Reel" : "Post",
          views: /^[\d,.]+[KM]?$/i.test(link.views) ? link.views : "",
        };
        if (!media.has(entry.code) || entry.format === "Reel")
          media.set(entry.code, entry);
      }
    if (!media.size)
      throw new Error("No verified public Instagram links returned.");
    return {
      links: [...media.values()],
      profileText: pages[0].text,
      warning:
        pages.length < 2
          ? "One Instagram tab could not be checked. Previously linked posts are kept."
          : "",
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN)
      await Promise.all(
        targets.map((targetId) =>
          send("Target.closeTarget", { targetId }).catch(() => {}),
        ),
      );
    if (context && socket.readyState === WebSocket.OPEN)
      await send("Target.disposeBrowserContext", {
        browserContextId: context,
      }).catch(() => {});
    socket.close();
  }
}
