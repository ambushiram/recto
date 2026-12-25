// shelf.js - what author and series pages share: List / Grid, the facts and traits of a group of books,
// and what the reader has read of them (reference/pages.md, "Book, series and author pages").

import { esc, cover, bookUrl, formatYear, formatForm, genreUrl, genreHtml } from "./ui.js";
import { lineage, bookTraits, ALL_METRICS } from "./engine.js";
import { mayBeSignedIn, readPublic } from "./session.js";

// ---------- List or Grid ----------

// Remembered in this browser for author and series pages together, apart from Books' own switch
const KEY = "recto-shelf-layout";
let layout = "list";
try { if (localStorage.getItem(KEY) === "grid") layout = "grid"; } catch { /* storage switched off: list */ }
export const isGrid = () => layout === "grid";

export const layoutSwitch = () => `<span class="side layout-pick">${["list", "grid"].map(l =>
  `<button type="button" class="f-link" data-layout="${l}" aria-pressed="${l === layout}">${l === "list" ? "List" : "Grid"}</button>`).join(" · ")}</span>`;

// draw() is called after every change
export function watchLayout(box, draw) {
  const buttons = [...box.querySelectorAll("[data-layout]")];
  for (const b of buttons) b.addEventListener("click", () => {
    if (layout === b.dataset.layout) return;
    layout = b.dataset.layout;
    try { localStorage.setItem(KEY, layout); } catch { /* then only until the page is left */ }
    for (const other of buttons) other.setAttribute("aria-pressed", String(other === b));
    draw();
  });
}

// One book in the grid: cover, title (with its place in the series: "1 · Neuromancer"), year, then an optional line
export function shelfTile(book, prefix = "", line = "") {
  return `<a href="${bookUrl(book)}" data-book="${book.id}">${cover(book)}
    <span class="t">${prefix ? `${esc(prefix)} · ` : ""}${esc(book.title)}</span>
    <span class="s">${formatYear(book.year)}<span class="read-mark"></span></span>${line ? `<span class="s">${esc(line)}</span>` : ""}</a>`;
}

// ---------- facts and traits ----------

// The genres (or influences) of several books, most common first. A linked pair (absurdist fiction
// and absurdism) counts once, under the more frequent name.
export function commonGenres(db, books, key, n, without = []) {
  const counts = new Map();
  for (const b of books) for (const id of b[key]) counts.set(id, (counts.get(id) || 0) + 1);
  const top = [];
  for (const [id] of [...counts].sort((a, b) => b[1] - a[1])) {
    if (top.length === n) break;
    if (!without.includes(id) && !top.some(t => (db.linked[t] || []).includes(id))) top.push(id);
  }
  return top;
}

// the Genres and Influences rows of the panel; influences leave out what any of the books has as a genre,
// also through a sub-genre (no Horror as an influence beside Supernatural horror)
export function genreFacts(db, books) {
  const links = ids => ids.map(id => `<a href="${genreUrl(id)}">${genreHtml(db.genreById[id].name)}</a>`).join(", ");
  const influences = commonGenres(db, books, "influence", 4, [...new Set(books.flatMap(b => b.primary).flatMap(id => [...lineage(db.genreById, id).keys()]))]);
  return [["Genres", links(commonGenres(db, books, "primary", 5))],
          ...influences.length ? [["Influences", links(influences)]] : []];
}

// "Novel, short stories, 1984–2010"; the most common form first
export function published(books) {
  const counts = new Map();
  for (const b of books) for (const f of b.forms) counts.set(f, (counts.get(f) || 0) + 1);
  const forms = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f]) => f);
  const years = books.map(b => b.year), from = Math.min(...years), to = Math.max(...years);
  return `${formatForm(forms)}, ${formatYear(from)}${to > from ? `–${formatYear(to)}` : ""}`;
}

// The traits of several books together: their average, where at least half have the score
export function groupTraits(db, books) {
  const metrics = {};
  for (const key of ALL_METRICS) {
    const values = books.map(b => b.metrics[key]).filter(v => v != null);
    metrics[key] = values.length * 2 >= books.length && values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }
  return bookTraits(db, { metrics });
}

// "Start with" on author pages: the book that's easiest to get into, by prose, structure and abstraction.
// Never a later volume of a series; from the side (fiction or nonfiction) the author mostly writes, and not a
// children's book unless most of the author's are. Only for authors with 4 or more books. Where that gives an odd
// answer, the book is picked by hand (data/author_notes.json; book.startHere, after data.js loadDetails).
const EASE = ["prose_density", "structural_complexity", "abstraction"];
export function startWith(db, books) {
  if (books.length < 4) return null;
  const picked = books.find(b => b.startHere);
  if (picked) return picked;
  const mostly = test => books.filter(test).length * 2 >= books.length;
  const isFiction = b => b.side === "fiction", forChildren = b => b.audience === "children" || b.audience === "middle_grade";
  const fiction = mostly(isFiction), children = mostly(forChildren);
  const ease = b => EASE.reduce((sum, key) => sum + (b.metrics[key] ?? 50), 0);
  return books.filter(b => (b.series_id == null || db.entryPoint[b.series_id] === b.id)
      && isFiction(b) === fiction && (children || !forChildren(b)))
    .sort((a, b) => ease(a) - ease(b) || a.year - b.year)[0] || null;
}

export const traitRows = traits => traits.map((t, i) => [i ? "" : "Traits",
  `<span class="trait" title="${esc(t.term)}"><span class="meter"><i style="width:${t.value}%"></i></span>${esc(t.term)}</span>`]);

// The panel's rows as on book pages: facts on the left, ending at the bottom; side (rating, traits) on the right.
// On phones the right-hand rows follow the facts.
export function panelGrid(facts, side) {
  const rows = Math.max(facts.length, side.length), cells = [];
  const cell = (cls, r, pr, html) => `<div class="${cls}" style="--r:${r};--pr:${pr}">${html}</div>`;
  facts.forEach(([k, v], i) => {
    const r = rows - facts.length + i + 1;
    cells.push(cell("k", r, i + 1, k), cell("v", r, i + 1, v));
  });
  if (side.length) for (let i = 0; i < rows; i++) {
    const [k, v] = side[i] || ["", ""], cls = `${side[i] ? "" : " empty"}${i ? "" : " first"}`;
    cells.push(cell(`sk${cls}`, i + 1, facts.length + 1 + i, k), cell(`sv${cls}`, i + 1, facts.length + 1 + i, v));
  }
  return `<div class="bk-grid">${cells.join("")}</div>`;
}

// ---------- ratings and what you've read ----------

// Map book id -> { score, count } for these books
export async function statsOf(books) {
  const ids = books.map(b => b.id), columns = "book_id,rating_count,score";
  let rows;
  if (mayBeSignedIn()) {
    const { supabase } = await import("./auth.js");
    const { data, error } = await supabase.from("book_stats").select(columns).in("book_id", ids);
    if (error) throw error;
    rows = data;
  } else rows = await readPublic(`book_stats?select=${columns}&book_id=in.(${ids.join(",")})`);
  return new Map((rows || []).filter(r => r.score != null).map(r => [r.book_id, { score: Number(r.score), count: r.rating_count }]));
}

// The ids of these books the signed-in reader has rated or marked as read; null when nobody is signed in
export async function readOf(books) {
  if (!mayBeSignedIn()) return null;
  const { supabase, myId } = await import("./auth.js");
  const me = await myId();
  if (!me) return null;
  const ids = books.map(b => b.id);
  const answers = await Promise.all(["ratings", "read_books"].map(table =>
    supabase.from(table).select("book_id").eq("user_id", me).in("book_id", ids)));
  for (const { error } of answers) if (error) throw error;
  return new Set(answers.flatMap(a => (a.data || []).map(r => r.book_id)));
}

// " · read" after the year of every read book on the page
export function markRead(box, read) {
  if (read) for (const el of box.querySelectorAll("[data-book]")) {
    const mark = el.querySelector(".read-mark");
    if (mark) mark.textContent = read.has(Number(el.dataset.book)) ? " · read" : "";
  }
}
