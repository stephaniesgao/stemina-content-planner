import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import logo from "./assets/stmn-periwinkle.png";
import { createPagesApi } from "../pages-data.mjs";
import {
  FORMATS,
  DAY_OWNERS,
  CALENDAR_START,
  localDate,
  monday,
  addDays,
  dayOwner,
  episodeNumber,
} from "../domain.mjs";
import { createWorkspaceRequests } from "../workspace.mjs";
import "./styles.css";

const owners = [...new Set(DAY_OWNERS.filter(Boolean))];
const pagesMode = import.meta.env.VITE_GITHUB_PAGES === "true";
const pagesApi = createPagesApi(import.meta.env.BASE_URL);
const today = () => localDate(new Date());
const monthStart = (date = new Date()) =>
  new Date(date.getFullYear(), date.getMonth(), 1);
const labelDate = (date, options) => date.toLocaleDateString("en-US", options);
const newPost = (date = today()) => ({
  title: "",
  caption: "",
  notes: "",
  hook: "",
  date,
  time: "18:00",
  owner: dayOwner(date),
  ownerAutomatic: true,
  channel: "Instagram",
  format: "Reel",
  pillar: "Everyday Stemina",
  status: date ? "Planned" : "Idea",
  image: "",
});

async function api(path, options = {}) {
  if (pagesMode) return pagesApi(path, options);
  const response = await fetch("/api" + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Could not save. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function Post({ post, onOpen, compact = false }) {
  const heading = (
    post.title.replace(/\s*#.*$/su, "").split(/(?<=[!?])\s+/u)[0] || post.title
  ).trim();
  if (post.permalink)
    return (
      <a
        className="post posted imported"
        href={post.permalink}
        target="_blank"
        rel="noreferrer"
        title={post.caption || post.title}
        aria-label={
          post.title + ", published " + post.date + ", open on Instagram"
        }
      >
        <span className="post-when">Published {post.format}</span>
        <strong>{heading}</strong>
        {!compact && (
          <span className="post-caption">{post.caption || post.title}</span>
        )}
        {post.publicViews && (
          <span className="post-details">
            {post.publicViewsCheckedAt &&
            post.publicViewsCheckedAt !== post.updatedAt
              ? "Last seen: "
              : ""}
            {post.publicViews} public views
          </span>
        )}
        <span className="post-details">View on Instagram ↗</span>
      </a>
    );
  return (
    <button
      className={"post" + (post.status === "Published" ? " posted" : "")}
      data-owner={post.owner}
      aria-label={
        post.title +
        ", " +
        (post.owner || "Unassigned") +
        ", " +
        (post.date || "No date") +
        " " +
        post.time +
        ", " +
        post.channel
      }
      onClick={onOpen}
    >
      <span className="post-when">
        <span>{post.date ? post.time : "No date"}</span>
        <span className="separator"> · </span>
        <span className="owner-full">{post.owner || "Unassigned"}</span>
        <abbr className="owner-short" title={post.owner || "Unassigned"}>
          {post.owner ? post.owner.slice(0, 3) : "—"}
        </abbr>
      </span>
      <strong>{post.title}</strong>
      <span className="post-details">
        {post.channel} · {post.format}
        {post.status === "Published" && (
          <span className="post-status">Posted</span>
        )}
        {post.status === "Idea" && (
          <span className="post-status idea">Idea</span>
        )}
      </span>
    </button>
  );
}

function App() {
  const [anchor, setAnchor] = useState(() => new Date());
  const [view, setView] = useState("month");
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [requests] = useState(createWorkspaceRequests);
  function refresh() {
    return requests.read(
      () => api("/posts"),
      (result) => {
        setPosts(result);
        setLoading(false);
        setError("");
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
  }
  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timeout);
  }, [notice]);
  async function save(post) {
    return requests.write(
      () =>
        api(post.id ? "/posts/" + post.id : "/posts", {
          method: post.id ? "PUT" : "POST",
          body: JSON.stringify(post),
        }),
      (result) => {
        setPosts((previous) => [
          result,
          ...previous.filter((p) => p.id !== result.id),
        ]);
        setEditing(null);
        setNotice("Saved.");
        refresh();
      },
      setSaving,
    );
  }
  async function remove(post) {
    return requests.write(
      () =>
        api("/posts/" + post.id, {
          method: "DELETE",
          headers: { "If-Match": post.updatedAt },
        }),
      () => {
        setPosts((previous) => previous.filter((p) => p.id !== post.id));
        setEditing(null);
        setNotice("Post deleted.");
        refresh();
      },
      setSaving,
    );
  }
  const month = monthStart(anchor);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const count =
    Math.ceil((((month.getDay() + 6) % 7) + lastDay.getDate()) / 7) * 7;
  const days = Array.from({ length: view === "month" ? count : 7 }, (_, i) =>
    addDays(monday(view === "month" ? month : anchor), i),
  );
  const unscheduled = posts.filter((post) => !post.date);
  return (
    <main>
      <header className="page-header">
        <div className="brand">
          <img src={logo} alt="Stemina" />
          <h1>Instagram calendar</h1>
        </div>
      </header>
      <InstagramCounts onSync={refresh} />
      <section
        aria-label={
          view === "month"
            ? "Monthly posting calendar"
            : "Weekly posting calendar"
        }
      >
        <div className="calendar-heading">
          <div>
            <h2>
              {view === "month"
                ? labelDate(month, { month: "long", year: "numeric" })
                : labelDate(days[0], { month: "short", day: "numeric" }) +
                  " – " +
                  labelDate(days[6], {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
            </h2>
            <p>Who’s posting, and what’s going out.</p>
          </div>
          <div className="calendar-controls">
            <div
              className="view-switch"
              role="group"
              aria-label="Calendar view"
            >
              <button
                aria-pressed={view === "month"}
                onClick={() => setView("month")}
              >
                Month
              </button>
              <button
                aria-pressed={view === "week"}
                onClick={() => setView("week")}
              >
                Week
              </button>
            </div>
            <nav aria-label={"Choose " + view}>
              <button
                className="icon"
                aria-label={"Previous " + view}
                onClick={() =>
                  setAnchor(
                    view === "month"
                      ? new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1)
                      : addDays(anchor, -7),
                  )
                }
              >
                <ChevronLeft size={19} />
              </button>
              <button onClick={() => setAnchor(new Date())}>This {view}</button>
              <button
                className="icon"
                aria-label={"Next " + view}
                onClick={() =>
                  setAnchor(
                    view === "month"
                      ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
                      : addDays(anchor, 7),
                  )
                }
              >
                <ChevronRight size={19} />
              </button>
            </nav>
          </div>
        </div>
        {error && (
          <div className="error" role="alert">
            {error}
            <button onClick={refresh}>Try again</button>
          </div>
        )}
        {loading ? (
          <p className="loading" role="status">
            Loading the calendar…
          </p>
        ) : (
          <>
            <div className={"weekday-head weekday-" + view}>
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                (day, index) => (
                  <div key={day}>
                    <span>{day}</span>
                  </div>
                ),
              )}
            </div>
            <div className={"calendar calendar-" + view}>
              {days.map((day) => {
                const date = localDate(day);
                const scheduled = posts
                  .filter((p) => p.date === date)
                  .sort((a, b) => a.time.localeCompare(b.time));
                return (
                  <section
                    className={
                      "day" +
                      (date === today() ? " today" : "") +
                      (view === "month" && day.getMonth() !== month.getMonth()
                        ? " outside"
                        : "")
                    }
                    key={date}
                    data-owner={dayOwner(date)}
                    aria-label={labelDate(day, {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                    })}
                  >
                    <header className="day-heading">
                      <div>
                        <span>{labelDate(day, { weekday: "short" })}</span>
                        <time dateTime={date}>{day.getDate()}</time>
                      </div>
                      {date >= CALENDAR_START && (
                        <p>
                          {dayOwner(date) ||
                            (episodeNumber(date)
                              ? "EP " + episodeNumber(date)
                              : "EP")}
                        </p>
                      )}
                    </header>
                    <div className="day-posts">
                      {scheduled.map((post) => (
                        <Post
                          key={post.id}
                          post={post}
                          compact={view === "month"}
                          onOpen={() => setEditing(post)}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </section>
      {unscheduled.length > 0 && (
        <section className="unscheduled" aria-label="Unscheduled posts">
          <h2>
            Not scheduled yet <span>{unscheduled.length}</span>
          </h2>
          <div>
            {unscheduled.map((post) => (
              <Post key={post.id} post={post} onOpen={() => setEditing(post)} />
            ))}
          </div>
        </section>
      )}
      <footer>
        Published posts open on Instagram. Nothing publishes automatically.
      </footer>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {editing && (
        <Editor
          post={editing}
          saving={saving}
          onSave={save}
          onDelete={remove}
          onClose={() => {
            setEditing(null);
            refresh();
          }}
          onKeepDraft={({ id, updatedAt, ...draft }) => setEditing(draft)}
        />
      )}
    </main>
  );
}

function InstagramCounts({ onSync }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    load();
    // Read the daily cache each minute so open views reflect background updates.
    const timer = setInterval(load, 60_000);
    const catchUp = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", catchUp);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, []);
  async function load(manual = false) {
    setLoading(true);
    setError("");
    try {
      setStats(await api("/instagram" + (manual === true ? "?refresh=1" : "")));
      await onSync();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section
      className="instagram"
      aria-label="Instagram analytics"
      aria-busy={loading}
    >
      <div className="instagram-title">
        <div>
          <h2>Instagram analytics</h2>
          <span>@stemina.stmn · public profile</span>
        </div>
        <button type="button" onClick={() => load(true)} disabled={loading}>
          {loading ? "Refreshing…" : pagesMode ? "Reload latest update" : "Refresh Instagram"}
        </button>
      </div>
      {loading && !stats && <p role="status">Checking public counts…</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => load(true)} disabled={loading}>
            Try again
          </button>
        </p>
      )}
      {stats && (
        <>
          <dl>
            {[
              ["Followers", stats.followers],
              ["Following", stats.following],
              ["Grid posts", stats.posts],
              ["Linked reels", stats.linkedReels ?? 0],
            ].map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {stats.approximate ? "≈" : ""}
                  {Number.isFinite(count) ? count.toLocaleString("en-US") : "—"}
                </dd>
              </div>
            ))}
          </dl>
          <p>
            {stats.stale && stats.checkedAt
              ? "Showing the last saved public counts."
              : "Public profile counts."}{" "}
            {stats.checkedAt && (
              <>Checked {new Date(stats.checkedAt).toLocaleString()}. </>
            )}
            <a href={stats.url} target="_blank" rel="noreferrer">
              View Instagram
            </a>
          </p>
        </>
      )}
      {stats?.mediaWarning && <p role="status">{stats.mediaWarning}</p>}
      {stats?.countsWarning && (
        <p role="status">
          {stats.countsWarning}
          {stats.mediaCheckedAt && (
            <>
              {" "}
              Posts synced {new Date(stats.mediaCheckedAt).toLocaleString()}.
            </>
          )}
        </p>
      )}
      <p>
        {pagesMode ? "Instagram updates daily. Reload checks the latest published update." : "Updates daily, with catch-up when reopened. Manual refreshes are cached for 15 minutes."} Reach and audience insights aren’t public.
      </p>
    </section>
  );
}

function Editor({ post, saving, onSave, onDelete, onClose, onKeepDraft }) {
  const [form, setForm] = useState(post);
  const [error, setError] = useState(null);
  const dialog = useRef(null);
  const dirty =
    JSON.stringify(form) !== JSON.stringify(post) ||
    (!post.id && Boolean(post.title || post.caption || post.notes));
  useEffect(() => {
    setForm(post);
    setError(null);
  }, [post]);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warnBeforeLeave = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeave);
    return () => window.removeEventListener("beforeunload", warnBeforeLeave);
  }, [dirty, saving]);
  function close() {
    if (!saving && (!dirty || window.confirm("Discard your unsaved changes?")))
      onClose();
  }
  function update(key, value) {
    setForm((previous) => ({
      ...previous,
      [key]: value,
      ...(key === "owner" ? { ownerAutomatic: false } : {}),
      ...(key === "date" && previous.ownerAutomatic === true
        ? { owner: dayOwner(value) }
        : {}),
    }));
    if (![404, 409].includes(error?.status)) setError(null);
  }
  async function submit(event) {
    event.preventDefault();
    setError(null);
    try {
      await onSave({
        ...form,
        status: form.status === "Planned" && !form.date ? "Idea" : form.status,
      });
    } catch (err) {
      setError(err);
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-labelledby="editor-title"
    >
      <form onSubmit={submit}>
        <header className="editor-heading">
          <h2 id="editor-title">{post.id ? "Edit post" : "Add post"}</h2>
          <button
            type="button"
            className="icon"
            aria-label="Close editor"
            disabled={saving}
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        <div className="editor-body">
          {error && (
            <div className="error" role="alert">
              {error.message}
              {[404, 409].includes(error.status) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onKeepDraft(form)}
                >
                  Keep my edits as a new post
                </button>
              )}
            </div>
          )}
          <fieldset disabled={saving}>
            <label>
              What’s going out?
              <input
                autoFocus
                required
                maxLength={140}
                value={form.title}
                onChange={(e) => update("title", e.target.value)}
                placeholder="e.g. Lemon set — behind the scenes"
              />
            </label>
            <div className="form-row">
              <label>
                Date
                <input
                  type="date"
                  value={form.date}
                  required={form.status === "Published"}
                  onChange={(e) => update("date", e.target.value)}
                />
              </label>
              <label>
                Time <small>team local time</small>
                <input
                  type="time"
                  required
                  value={form.time}
                  onChange={(e) => update("time", e.target.value)}
                />
              </label>
            </div>
            <div className="owner-row">
              <label>
                Who’s posting?
                <select
                  value={form.owner}
                  onChange={(e) => update("owner", e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {[...new Set([...owners, form.owner].filter(Boolean))].map(
                    (owner) => (
                      <option key={owner}>{owner}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <label>
              Caption <small>optional</small>
              <textarea
                rows={4}
                maxLength={6000}
                value={form.caption}
                onChange={(e) => update("caption", e.target.value)}
                placeholder="What should the post say?"
              />
            </label>
            <details>
              <summary>More details</summary>
              <label>
                Format
                <select
                  value={form.format}
                  onChange={(e) => update("format", e.target.value)}
                >
                  {FORMATS.map((format) => (
                    <option key={format}>{format}</option>
                  ))}
                </select>
              </label>
              <label>
                Notes
                <textarea
                  rows={3}
                  maxLength={6000}
                  value={form.notes}
                  onChange={(e) => update("notes", e.target.value)}
                />
              </label>
              {form.hook && <p className="saved-hook">{form.hook}</p>}
            </details>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={form.status === "Published"}
                onChange={(e) =>
                  update(
                    "status",
                    e.target.checked
                      ? "Published"
                      : form.date
                        ? "Planned"
                        : "Idea",
                  )
                }
              />
              Already posted
            </label>
          </fieldset>
        </div>
        <div className="editor-actions">
          {post.id && (
            <button
              type="button"
              className="delete"
              disabled={saving}
              onClick={async () => {
                if (!window.confirm("Delete this post?")) return;
                try {
                  await onDelete(form);
                } catch (err) {
                  setError(err);
                }
              }}
            >
              Delete post
            </button>
          )}
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={saving} type="submit">
            {saving ? "Saving…" : "Save post"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

createRoot(document.getElementById("root")).render(<App />);
