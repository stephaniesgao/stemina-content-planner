import {fetchAvailableInstagramCounts,fetchPublishedInstagram,mergePublishedInstagram,mergePublicProfileCounts} from "./instagram.mjs";
export async function refreshSnapshot(previous = {}, {
  counts = fetchAvailableInstagramCounts,
  publications = fetchPublishedInstagram,
  now = () => new Date().toISOString(),
} = {}) {
  let instagram = await counts(previous.instagram);
  const checkedAt = now();
  instagram = {...instagram, mediaAttemptAt:checkedAt,mediaCheckedAt:previous.instagram?.mediaCheckedAt || null};
  const records = new Map((previous.posts || []).map(post => [post.id,post]));
  try {
    const result = await publications([...records.values()].map(post => ({url:post.permalink,format:post.format,views:post.publicViews})));
    for (const post of result.media) records.set(post.id,{
      ...mergePublishedInstagram(post,records.get(post.id),checkedAt),updatedAt:checkedAt,
    });
    instagram = mergePublicProfileCounts(instagram,result.profileText || "");
    instagram.mediaCheckedAt = checkedAt;
    instagram.mediaWarning = result.warning || "";
  } catch {
    instagram.mediaWarning = "Could not refresh published posts. Previously linked posts are kept.";
  }
  const posts = [...records.values()].sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  instagram.linkedReels = posts.filter(post => post.format === "Reel").length;
  if (!posts.length) throw new Error("No verified Instagram publications are available.");
  return {version:1,posts,instagram};
}
