// score.js - a book's score from all readers' ratings. Apart from ratings.js so that a signed-out visitor's
// book page can show it without loading the Supabase library.

import { readPublic } from "./session.js";

export const MIN_RATINGS = 5;   // a book shows its score once it has this many ratings

// the book_stats row, for signed-out visitors (null: no ratings yet)
export const publicStats = async bookId => (await readPublic(`book_stats?select=*&book_id=eq.${Number(bookId)}`))[0] ?? null;

// "3.9 from 12 ratings" / "Not enough ratings yet (2)" / "No ratings yet"
export function scoreText(stats) {
  const n = stats ? stats.rating_count : 0;
  if (!n) return "No ratings yet";
  if (n < MIN_RATINGS) return `Not enough ratings yet (${n} so far)`;
  return `<b class="num">${Number(stats.score).toFixed(2)}</b> <span class="muted">from ${n} ratings</span>`;
}
