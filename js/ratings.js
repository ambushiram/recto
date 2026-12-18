// ratings.js - reading and saving ratings, and the half-star widget.
// Stars are stored as 1-10 (half stars); shown as 0.5-5.

import { supabase, myProfile } from "./auth.js";

export const MIN_RATINGS = 5;   // a book shows its score once it has this many ratings
export const asStars = n => (n / 2).toFixed(1).replace(/\.0$/, "");   // 7 -> "3.5", 8 -> "4"

export async function bookStats(bookId) {
  const { data, error } = await supabase.from("book_stats").select("*").eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function myRating(bookId) {
  const me = await myProfile();
  if (!me) return null;
  const { data, error } = await supabase.from("ratings").select("stars")
    .eq("user_id", me.id).eq("book_id", bookId).maybeSingle();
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
  const me = await myProfile();
  const { data, error } = await supabase.from("want_to_read").select("book_id").eq("user_id", me.id).eq("book_id", bookId).maybeSingle();
  if (error) throw error;
  return !!data;
}
export async function setWanted(bookId, on) {
  const me = await myProfile();
  const { error } = on
    ? await supabase.from("want_to_read").insert({ user_id: me.id, book_id: bookId })
    : await supabase.from("want_to_read").delete().eq("user_id", me.id).eq("book_id", bookId);
  if (error) throw error;
}
// the signed-in reader's whole list, newest first
export async function wantList() {
  const me = await myProfile();
  const { data, error } = await supabase.from("want_to_read").select("book_id, created_at").eq("user_id", me.id).order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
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

// all ratings of one reader the visitor may see (none if they're hidden)
export async function ratingsOf(userId) {
  return allRows((from, to) => supabase.from("ratings").select("book_id, stars, updated_at")
    .eq("user_id", userId).order("updated_at", { ascending: false }).order("book_id").range(from, to));
}

// "3.9 from 12 ratings" / "Not enough ratings yet (2)" / "No ratings yet"
export function scoreText(stats) {
  const n = stats ? stats.rating_count : 0;
  if (!n) return "No ratings yet";
  if (n < MIN_RATINGS) return `Not enough ratings yet (${n} so far)`;
  return `<b class="num">${Number(stats.score).toFixed(2)}</b> <span class="muted">from ${n} ratings</span>`;
}

// read-only stars, e.g. on profiles
export function starsShown(stars) {
  return `<span class="stars small" aria-label="${asStars(stars)} stars"><span class="stars-base" aria-hidden="true">★★★★★</span><span class="stars-fill" style="width:${stars * 10}%" aria-hidden="true">★★★★★</span></span>`;
}

// the clickable widget: ten invisible halves over five stars; onPick(stars or null)
export function starWidget(el, value, onPick) {
  let current = value;
  el.innerHTML = `
    <span class="stars" role="group" aria-label="Your rating">
      <span class="stars-base" aria-hidden="true">★★★★★</span>
      <span class="stars-fill" aria-hidden="true">★★★★★</span>
      <span class="stars-hit">${Array.from({ length: 10 }, (_, i) =>
        `<button type="button" data-v="${i + 1}" aria-label="${asStars(i + 1)} stars"></button>`).join("")}</span>
    </span>
    <span class="stars-label num"></span>
    <button type="button" class="link-button" data-clear hidden>Remove</button>`;
  const fill = el.querySelector(".stars-fill");
  const label = el.querySelector(".stars-label");
  const clear = el.querySelector("[data-clear]");
  const paint = v => {
    fill.style.width = `${(v || 0) * 10}%`;
    label.textContent = v ? asStars(v) : "";
  };
  const settle = () => {
    paint(current);
    clear.hidden = current == null;
    el.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.v === current)));
  };
  el.querySelectorAll("[data-v]").forEach(b => {
    b.addEventListener("mouseenter", () => paint(+b.dataset.v));
    b.addEventListener("focus", () => paint(+b.dataset.v));
    b.addEventListener("click", async () => {
      const v = +b.dataset.v;
      const before = current;
      current = v; settle();
      try { await onPick(v); } catch (e) { current = before; settle(); throw e; }
    });
  });
  el.querySelector(".stars").addEventListener("mouseleave", () => paint(current));
  clear.addEventListener("click", async () => {
    const before = current;
    current = null; settle();
    try { await onPick(null); } catch (e) { current = before; settle(); throw e; }
  });
  settle();
}
