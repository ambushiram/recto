// charts.js - "Highest rated" on Books and Series (notes/2026-12-18-charts.md, t39).
// A book's figure is book_stats.score, the same number its page shows ("4.21 from 12 ratings"):
// weighted by how much each reader counts and pulled towards the site average while ratings are few.
// Ratings are shown only under this sort.

import { titleKey, titleCollator } from "./ui.js";
import { MIN_RATINGS as CHART_MIN } from "./score.js";   // ratings a book needs to be ranked: as many as to show its score

export { CHART_MIN };

// Map book id -> { score, count } for every book with CHART_MIN+ ratings (one request per 1,000 books)
export async function loadChartStats() {
  const [{ supabase }, { allRows }] = await Promise.all([import("./auth.js"), import("./ratings.js")]);
  const rows = await allRows((from, to) => supabase.from("book_stats").select("book_id, rating_count, score")
    .gte("rating_count", CHART_MIN).order("book_id").range(from, to));
  return new Map(rows.filter(r => r.rating_count >= CHART_MIN && r.score != null)
    .map(r => [r.book_id, { score: Number(r.score), count: r.rating_count }]));
}

const ranked = (stats, id) => { const s = stats.get(id); return s && s.count >= CHART_MIN ? s : null; };

// books with enough ratings, highest first; ties go to more ratings, then title
export function rankBooks(books, stats) {
  return books.filter(b => ranked(stats, b.id)).sort((a, b) => {
    const x = stats.get(a.id), y = stats.get(b.id);
    return y.score - x.score || y.count - x.count || titleCollator.compare(titleKey(a.title), titleKey(b.title));
  });
}

// a series: the plain average of its volumes' figures (Iram: the site rates books, not series), counting
// only volumes with enough ratings; ranked once at least half its volumes, and at least 2, have them
export function seriesFigure(volumes, stats) {
  const rated = volumes.map(b => ranked(stats, b.id)).filter(Boolean);
  if (rated.length < Math.max(2, Math.ceil(volumes.length / 2))) return null;
  return { score: rated.reduce((t, s) => t + s.score, 0) / rated.length,
           count: rated.reduce((t, s) => t + s.count, 0), rated: rated.length };
}

export const scoreText = score => score.toFixed(2);
const countText = n => n.toLocaleString("en");

// on a cover's bottom-right corner (Books grid); read out as "Average 4.62 from 212 ratings"
export function chartBadge(s) {
  return `<span class="chart-badge"><span class="sr-only">Average </span><b><span aria-hidden="true">★ </span>${scoreText(s.score)}</b><span class="sr-only"> from</span> <span class="n">${countText(s.count)}</span><span class="sr-only"> ratings</span></span>`;
}

// the right-hand column of a ranked row (Books list, Series)
export function chartScore(s) {
  return `<span class="lscore"><b><span aria-hidden="true">★ </span>${scoreText(s.score)}</b><span class="n">${countText(s.count)} ${s.count === 1 ? "rating" : "ratings"}</span></span>`;
}

export const rankCell = n => `<span class="rank">${n}</span>`;
