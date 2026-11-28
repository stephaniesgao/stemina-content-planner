export const STATUSES = ["Idea", "Draft", "Ready", "Planned", "Published"];
export const CHANNELS = ["Instagram"];
export const FORMATS = ["Reel", "Carousel", "Photo", "Story"];
export const PILLARS = [
  "Everyday Stemina",
  "Product stories",
  "Behind the seams",
  "Our community",
];
export const DAY_OWNERS = [
  "Jasmine",
  "Ena",
  "Stephanie",
  "Jasmine",
  "Ena",
  "Stephanie",
  "",
];
export const CALENDAR_START = "2026-11-29";
// The founder series begins on the first Sunday the owner requested.
export function episodeNumber(date) {
  const start = Date.parse(CALENDAR_START);
  const value = Date.parse(date);
  return Number.isFinite(value) &&
    value >= start &&
    new Date(value).getUTCDay() === 0
    ? 1 + Math.round((value - start) / (7 * 86400000))
    : null;
}
export function dayOwner(date) {
  return date
    ? DAY_OWNERS[(new Date(`${date}T12:00:00`).getDay() + 6) % 7] || ""
    : "";
}
export const IMAGES = [
  "/lookbook/set-01-indie-pink-olive.webp",
  "/lookbook/set-02-lemon-indigo.webp",
  "/lookbook/fleece-sets.webp",
  "/lookbook/sketch-lounge-set.webp",
  "/lookbook/sketch-fleece-sets.webp",
];
export function validatePost(input) {
  const post = {};
  for (const [key, max] of Object.entries({
    title: 140,
    caption: 6000,
    notes: 6000,
    hook: 500,
    owner: 80,
  })) {
    if (typeof input[key] !== "string" || input[key].length > max)
      throw new Error(`Invalid ${key}`);
    post[key] = input[key].trim();
  }
  if (!post.title) throw new Error("Give your post a title");
  for (const [key, allowed] of Object.entries({
    status: STATUSES,
    channel: CHANNELS,
    format: FORMATS,
    pillar: PILLARS,
  })) {
    if (!allowed.includes(input[key])) throw new Error(`Invalid ${key}`);
    post[key] = input[key];
  }
  if (
    typeof input.date !== "string" ||
    (input.date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
        !Number.isFinite(Date.parse(input.date)) ||
        new Date(input.date).toISOString().slice(0, 10) !== input.date))
  )
    throw new Error("Choose a valid date");
  if (
    typeof input.time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)
  )
    throw new Error("Choose a valid time");
  if (input.image && !IMAGES.includes(input.image))
    throw new Error("Choose an image from the library");
  if (["Planned", "Published"].includes(post.status) && !input.date)
    throw new Error("Add a date before planning or publishing");
  post.date = input.date;
  post.time = input.time;
  post.image = input.image || "";
  post.ownerAutomatic = input.ownerAutomatic === true;
  return post;
}
export function localDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function monday(date = new Date()) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}
export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
