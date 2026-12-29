// ratings.js - reading and saving ratings, and the half-star widget.
// Stars are stored as 1-10 (half stars); shown as 0.5-5.

import { supabase, myProfile, myId } from "./auth.js";
export { MIN_RATINGS } from "./score.js";

export const asStars = n => (n / 2).toFixed(1).replace(/\.0$/, "");   // 7 -> "3.5", 8 -> "4"

export async function bookStats(bookId) {
  const { data, error } = await supabase.from("book_stats").select("*").eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function myRating(bookId) {
  const id = await myId();
  if (!id) return null;
  const { data, error } = await supabase.from("ratings").select("stars")
    .eq("user_id", id).eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return data ? data.stars : null;
}

export async function setRating(bookId, stars) {
  const me = await myProfile();
  const { error } = stars == null
    ? await supabase.from("ratings").delete().eq("user_id", me.id).eq("book_id", bookId)
    : await supabase.from("ratings").upsert({ user_id: me.id, book_id: bookId, stars }, { onConflict: "user_id,book_id" });
  if (error) throw error;
}

// ---------- want to read: a private list (supabase/update-want-to-read.sql) ----------
// is this book on the signed-in reader's list? (throws if the table isn't there yet)
export async function isWanted(bookId) {
  const id = await myId();
  const { data, error } = await supabase.from("want_to_read").select("book_id").eq("user_id", id).eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return !!data;
}
export async function setWanted(bookId, on) {
  const me = await myProfile();
  const { error } = on
    ? await supabase.from("want_to_read").upsert({ user_id: me.id, book_id: bookId }, { onConflict: "user_id,book_id", ignoreDuplicates: true })
    : await supabase.from("want_to_read").delete().eq("user_id", me.id).eq("book_id", bookId);
  if (error) throw error;
}
// the signed-in reader's whole list, newest first
export async function wantList() {
  const id = await myId();
  const { data, error } = await supabase.from("want_to_read").select("book_id, created_at").eq("user_id", id).order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// ---------- read, not rated: a private list (supabase/update-read-books.sql); a rated book counts as read without it ----------
export async function isRead(bookId) {
  const id = await myId();
  const { data, error } = await supabase.from("read_books").select("book_id").eq("user_id", id).eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return !!data;
}
export async function setRead(bookId, on) {
  const me = await myProfile();
  const { error } = on
    ? await supabase.from("read_books").upsert({ user_id: me.id, book_id: bookId }, { onConflict: "user_id,book_id", ignoreDuplicates: true })
    : await supabase.from("read_books").delete().eq("user_id", me.id).eq("book_id", bookId);
  if (error) throw error;
}
// the signed-in reader's whole list, newest first
export async function readList() {
  const id = await myId();
  return allRows((from, to) => supabase.from("read_books").select("book_id, created_at")
    .eq("user_id", id).order("created_at", { ascending: false }).order("book_id").range(from, to));
}

// ---------- volumes of a manga or comic (supabase/update-volumes.sql): both private to the reader ----------
// { volume: your stars 1-10 }
export async function volumeRatings(bookId) {
  const id = await myId();
  const data = await allRows((from, to) => supabase.from("volume_ratings").select("part, stars")
    .eq("user_id", id).eq("book_id", bookId).order("part").range(from, to));
  return Object.fromEntries(data.map(r => [r.part, r.stars]));
}
export async function rateVolume(bookId, part, stars) {
  const me = await myProfile();
  const { error } = stars == null
    ? await supabase.from("volume_ratings").delete().eq("user_id", me.id).eq("book_id", bookId).eq("part", part)
    : await supabase.from("volume_ratings").upsert({ user_id: me.id, book_id: bookId, part, stars }, { onConflict: "user_id,book_id,part" });
  if (error) throw error;
}
// the volume the reader has read up to, 0 for none (throws if the table isn't there yet)
export async function readUpTo(bookId) {
  const id = await myId();
  const { data, error } = await supabase.from("read_up_to").select("volume").eq("user_id", id).eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return data ? data.volume : 0;
}
export async function setReadUpTo(bookId, volume) {
  const me = await myProfile();
  const { error } = volume
    ? await supabase.from("read_up_to").upsert({ user_id: me.id, book_id: bookId, volume }, { onConflict: "user_id,book_id" })
    : await supabase.from("read_up_to").delete().eq("user_id", me.id).eq("book_id", bookId);
  if (error) throw error;
}

// Supabase sends at most 1,000 rows per request; this asks page by page until a short page comes back.
// query(from, to) builds the request for one page.
export async function allRows(query) {
  const PAGE = 1000, rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}

// The rows for a long list of ids. The ids go in the address, and a few hundred usernames' ids make it longer
// than the server takes, so this asks for 100 at a time. query(some) builds the request for some of them.
export async function inParts(ids, query) {
  const parts = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  const answers = await Promise.all(parts.map(some => query(some)));
  for (const { error } of answers) if (error) throw error;
  return answers.flatMap(a => a.data || []);
}

// all ratings of one reader the visitor may see (none if they're hidden)
export async function ratingsOf(userId) {
  return allRows((from, to) => supabase.from("ratings").select("book_id, stars, updated_at")
    .eq("user_id", userId).order("updated_at", { ascending: false }).order("book_id").range(from, to));
}

// read-only stars, e.g. on profiles
export function starsShown(stars) {
  return `<span class="stars small" aria-label="${asStars(stars)} stars"><span class="stars-base" aria-hidden="true">★★★★★</span><span class="stars-fill" style="width:${stars * 10}%" aria-hidden="true">★★★★★</span></span>`;
}

// the clickable widget: ten invisible halves over five stars; onPick(stars or null) saves, and says so itself if
// that fails. One is saved at a time and the last click wins, however slowly the answers come.
// again: clicking the stars you gave takes them back, for lists of stars without room for "Remove rating"
export function starWidget(el, value, onPick, { again = false } = {}) {
  let current = value, saved = value, saving = false;
  el.innerHTML = `
    <span class="stars-box"><span class="stars" role="group" aria-label="Your rating">
      <span class="stars-base" aria-hidden="true">★★★★★</span>
      <span class="stars-fill" aria-hidden="true">★★★★★</span>
      <span class="stars-hit">${Array.from({ length: 10 }, (_, i) =>
        `<button type="button" data-v="${i + 1}" aria-label="${asStars(i + 1)} stars"></button>`).join("")}</span>
    </span>
    <span class="stars-label num"></span></span>
    <button type="button" class="link-button" data-clear hidden>Remove rating</button>`;
  const fill = el.querySelector(".stars-fill");
  const label = el.querySelector(".stars-label");
  const clear = el.querySelector("[data-clear]");
  const paint = v => {
    fill.style.width = `${(v || 0) * 10}%`;
    label.textContent = v ? asStars(v) : "";
  };
  const settle = () => {
    paint(current);
    clear.hidden = again || current == null;
    el.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.v === current)));
  };
  const pick = async v => {
    current = v; settle();
    if (saving) return;   // the loop below gets to it
    saving = true;
    try {
      while (current !== saved) { const next = current; await onPick(next); saved = next; }
    } catch (e) { console.warn("Rating not saved:", e); current = saved; settle(); }
    finally { saving = false; }
  };
  el.querySelectorAll("[data-v]").forEach(b => {
    b.addEventListener("mouseenter", () => paint(+b.dataset.v));
    b.addEventListener("focus", () => paint(+b.dataset.v));
    b.addEventListener("click", () => pick(again && +b.dataset.v === current ? null : +b.dataset.v));
  });
  el.querySelector(".stars").addEventListener("mouseleave", () => paint(current));
  clear.addEventListener("click", () => pick(null));
  settle();
}
