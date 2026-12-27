// reviews.js - reviews, votes on reviews, and the comment box on book pages.

import { supabase, myProfile } from "./auth.js";
import { allRows, inParts } from "./ratings.js";

export const REVIEW_MIN = 200, REVIEW_MAX = 10000, COMMENT_MAX = 1500;
export const REVIEW_AGE_DAYS = 3, REVIEW_MIN_RATINGS = 5;

const check = ({ data, error }) => { if (error) throw error; return data; };

// usernames and ratings for a set of readers (ratings only where they're public)
async function readersFor(userIds, bookId) {
  if (!userIds.length) return { names: {}, stars: {} };
  const ids = [...new Set(userIds)];
  const [people, ratings] = await Promise.all([
    inParts(ids, some => supabase.from("profiles").select("id, username").in("id", some)),
    bookId == null ? [] : inParts(ids, some => supabase.from("ratings").select("user_id, stars").eq("book_id", bookId).in("user_id", some)),
  ]);
  return {
    names: Object.fromEntries(people.map(p => [p.id, p.username])),
    stars: Object.fromEntries(ratings.map(r => [r.user_id, r.stars])),
  };
}

// Reviews of one book, best first. A new review gets a head start that fades over three days,
// so the first reviews don't stay on top forever.
export async function reviewsFor(bookId) {
  const rows = await allRows((from, to) => supabase.from("reviews_scored").select("*").eq("book_id", bookId).order("id").range(from, to));
  const { names, stars } = await readersFor(rows.map(r => r.user_id), bookId);
  const ageDays = r => (Date.now() - new Date(r.created_at)) / 864e5;
  const rank = r => r.score + Math.max(0, REVIEW_AGE_DAYS - ageDays(r));
  return rows.map(r => ({ ...r, username: names[r.user_id] || "deleted", stars: stars[r.user_id] ?? null }))
    .sort((a, b) => rank(b) - rank(a) || new Date(b.created_at) - new Date(a.created_at));
}

// The newest well-received reviews anywhere (net score 1 or more, not hidden, no spoilers),
// for the front page. Returns [] on any problem, so the page falls back to its placeholder reviews.
export async function latestGoodReviews(n = 5) {
  try {
    const rows = check(await supabase.from("reviews_scored").select("id, user_id, book_id, body, created_at, score")
      .eq("hidden", false).eq("has_spoilers", false).order("created_at", { ascending: false }).limit(60))
      .filter(r => r.score >= 1).slice(0, n);
    const { names } = await readersFor(rows.map(r => r.user_id), null);
    return rows.map(r => ({ ...r, username: names[r.user_id] || "deleted" }));
  } catch (error) {
    console.warn("Recent reviews not available:", error);
    return [];
  }
}

export async function myVotes(reviewIds) {
  const me = await myProfile();
  if (!me || !reviewIds.length) return {};
  const rows = await inParts(reviewIds, some => supabase.from("review_votes").select("review_id, value").eq("user_id", me.id).in("review_id", some));
  return Object.fromEntries(rows.map(v => [v.review_id, v.value]));
}

// value: 1, -1, or null to take the vote back
export async function vote(reviewId, value) {
  const me = await myProfile();
  check(value == null
    ? await supabase.from("review_votes").delete().eq("user_id", me.id).eq("review_id", reviewId)
    : await supabase.from("review_votes").upsert({ user_id: me.id, review_id: reviewId, value }, { onConflict: "user_id,review_id" }));
}

// what still stands between the reader and writing a review (empty list = may review)
export async function reviewBlockers(me) {
  const blockers = [];
  const days = (Date.now() - new Date(me.created_at)) / 864e5;
  if (days < REVIEW_AGE_DAYS) {
    const left = Math.ceil(REVIEW_AGE_DAYS - days);
    blockers.push(`your account is ${REVIEW_AGE_DAYS} days old (${left} more ${left === 1 ? "day" : "days"} to go)`);
  }
  const rated = check(await supabase.from("ratings").select("book_id").eq("user_id", me.id).limit(REVIEW_MIN_RATINGS)).length;
  if (rated < REVIEW_MIN_RATINGS) blockers.push(`you've rated ${REVIEW_MIN_RATINGS} books (${rated} so far)`);
  if (me.banned_until && new Date(me.banned_until) > new Date()) blockers.push("your suspension has ended");
  return blockers;
}

export async function saveReview(bookId, body, hasSpoilers, existingId = null) {
  const me = await myProfile();
  const fields = { body, has_spoilers: hasSpoilers };
  check(existingId
    ? await supabase.from("reviews").update(fields).eq("id", existingId)
    : await supabase.from("reviews").insert({ ...fields, user_id: me.id, book_id: bookId }));
}

export async function deleteReview(id) {
  check(await supabase.from("reviews").delete().eq("id", id));
}

export async function commentsFor(bookId, limit = 50) {
  const rows = check(await supabase.from("comments").select("*").eq("book_id", bookId)
    .order("created_at", { ascending: false }).limit(limit));
  const { names } = await readersFor(rows.map(c => c.user_id), null);
  return rows.map(c => ({ ...c, username: names[c.user_id] || "deleted" }));
}

export async function addComment(bookId, body, hasSpoilers) {
  const me = await myProfile();
  check(await supabase.from("comments").insert({ user_id: me.id, book_id: bookId, body, has_spoilers: hasSpoilers }));
}

export async function deleteComment(id) {
  check(await supabase.from("comments").delete().eq("id", id));
}

// moderators: hide or show a review or comment, and note it in the moderation log
export async function setHidden(table, id, hidden, reason = "") {
  const me = await myProfile();
  check(await supabase.from(table).update({ hidden }).eq("id", id));
  check(await supabase.from("moderation_log").insert({
    moderator: me.id, action: hidden ? "hide" : "unhide",
    target_type: table === "reviews" ? "review" : "comment", target_id: String(id), reason,
  }));
}
