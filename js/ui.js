// ui.js - small building blocks shared by all pages.

import { METRIC_TERMS, inWords, lineage, lowerTerm } from "./engine.js";

// Safe way to put text into HTML (stops titles with < or & from breaking the page)
export function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Same rule as make_slug in scripts/common.py
export function slugify(text) {
  return String(text).toLowerCase().replace(/['’]/g, "").replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// ---------- search ----------

// Lowercase and without accents, so "kobo abe" finds "Kōbō Abe"
export function fold(text) {
  return String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// How well a name matches what was typed (q already folded): 0 = exact, 1 = starts with it,
// 2 = a word starts with it, 3 = somewhere inside, null = no match. A leading "the " is ignored.
export function matchRank(name, q) {
  const t = fold(name), bare = t.replace(/^(the|a|an) /, "");
  if (t === q || bare === q) return 0;
  if (t.startsWith(q) || bare.startsWith(q)) return 1;
  if (` ${t}`.includes(` ${q}`)) return 2;
  return t.includes(q) ? 3 : null;
}

// Best matches first; ties go to the shorter name, then A-Z.
// key(item) gives the name; extraKey (optional) is a second name worth matching (a book's author).
// Order: title exact / starts with / word starts with, then author word match, then title or
// author containing it anywhere ("abe" finds Kōbō Abe's books before "Babel").
export function searchItems(items, query, n, key, extraKey = null) {
  const q = fold(query);
  if (q.length < 2) return [];
  const ranked = [];
  for (const item of items) {
    const t = matchRank(key(item), q);
    const e = extraKey ? matchRank(extraKey(item), q) : null;
    const r = t != null && t <= 2 ? t
            : e != null && e <= 2 ? 3
            : t != null ? 4
            : e != null ? 5 : null;
    if (r != null) ranked.push([r, key(item), item]);
  }
  ranked.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]));
  return ranked.slice(0, n).map(x => x[2]);
}

// Genre names are matched more loosely: hyphens and "&" don't matter ("coming of age"), nor do other
// common ways of writing them ("sci-fi", "SF", "cozy", "non-fiction"), and the words can stand apart
// ("epic fantasy" finds High / epic fantasy). Works the same on the name and on what was typed.
const genreWords = text => fold(text).replace(/&/g, " and ").replace(/[^\p{L}\p{N}+]+/gu, " ").trim()
  .replace(/\bsci ?fi\b|\bsf\b/g, "science fiction").replace(/\bnon fiction\b/g, "nonfiction").replace(/\bcozy\b/g, "cosy");

// The best n genres for the site search, as { genre, exact }; exact = the whole name was typed.
export function searchGenres(nodes, query, n) {
  const q = genreWords(query);
  if (q.length < 2) return [];
  const typed = q.split(" "), ranked = [];
  for (const genre of nodes) {
    const name = genreWords(genre.name);
    const r = matchRank(name, q) ?? (typed.every(w => ` ${name}`.includes(` ${w}`)) ? 4 : null);
    // the middle of a word counts from 4 letters: "punk" finds Cyberpunk, "it" doesn't find Maritime
    if (r != null && (r !== 3 || q.length > 3)) ranked.push([r, name, genre]);
  }
  ranked.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]));
  return ranked.slice(0, n).map(([r, , genre]) => ({ genre, exact: r === 0 }));
}

export const bookUrl = book => `book.html?id=${book.id}`;
export const seriesUrl = series => `series.html?id=${series.id}`;
// One entry of a list, a book or a whole series, as { book, series, title, author, size, url }; null if it's gone.
// For a series, book is the one whose cover stands for it, and name and count replace the series' own
// (The Lord of the Rings is 3 of the 4 books in Middle-earth).
export function listItem(db, { book, series, first, name, count }) {
  if (series == null) return book ? { book, title: book.title, author: book.author, url: bookUrl(book) } : null;
  const s = db.seriesById[series], volumes = s?.volumes.map(v => db.bookById[v.book_id]).filter(Boolean) || [];
  if (!volumes.length) return null;
  const n = count || volumes.length, authors = new Set(volumes.map(b => b.author));
  return { book: first || db.bookById[db.entryPoint[s.id]] || volumes[0], series: s, title: name || s.name, url: seriesUrl(s),
           author: authors.size === 1 ? volumes[0].author : "Several authors", size: `Series, ${n} ${n === 1 ? "book" : "books"}` };
}
export const authorUrl = key => `author.html?name=${encodeURIComponent(key)}`;   // key: book.people, or authorPage() in data.js
// [{ name, key }] as links: "A, B and C"
export const peopleLinks = people => inWords(people.map(p => `<a href="${authorUrl(p.key)}">${esc(p.name)}</a>`));
// the names in a byline, one by one, for finding a book by any of its authors
export const bylineNames = byline => String(byline || "").split(/\s*[,;&]\s*|\s+and\s+/).filter(Boolean);
export const genreUrl = id => `genre.html?id=${encodeURIComponent(id)}`;

// Cover image, or a plain block with the title when there's no cover.
// Since 18 Dec 2026 covers are kept on incunable itself (covers/38.webp?v=..., 400px wide; see
// scripts/host_covers.py). A cover not saved yet still comes from Open Library: its large size
// (-L, ~500px wide) for big covers, the medium size (-M, ~180px) for small ones, with the large
// one where a cover is shown big (phone grids on sharp screens). large = true: book and series pages.
export function cover(book, large = false) {
  if (book.cover && book.cover.startsWith("covers/"))
    return keptCover(book.cover);
  if (book.cover && !large && /-L\.jpg$/.test(book.cover)) {
    const medium = book.cover.replace(/-L\.jpg$/, "-M.jpg");
    return `<img class="cover" src="${esc(medium)}" srcset="${esc(medium)} 180w, ${esc(book.cover)} 500w"
      sizes="auto, (max-width: 600px) 45vw, 110px" alt="" loading="lazy">`;
  }
  if (book.cover) return `<img class="cover" src="${esc(book.cover)}" alt="" loading="lazy">`;
  return `<span class="cover cover-empty">${esc(book.title)}</span>`;
}

// Fetches the first few covers of a page that still waits for something else before it can be drawn
export function warmCovers(books, small = false, n = 8) {
  for (const book of books.slice(0, n)) {
    if (book.cover) new Image().src = small ? book.cover.replace("covers/", "covers/small/") : book.cover;
  }
}

// The same for places that show covers up to about 60 pixels wide (rows, the front page's wall, list cards):
// the small copy, 5 KB instead of 20 (scripts/host_covers.py keeps both).
export function smallCover(book) {
  if (!book.cover?.startsWith("covers/")) return cover(book);
  return keptCover(book.cover.replace("covers/", "covers/small/"));
}
// first-screen.js turns data-src into src, visible covers first
const keptCover = address => `<img class="cover" data-src="${esc(address)}" alt="" loading="lazy" decoding="async">`;

export function formatYear(year) {
  if (year == null) return "";
  return year < 0 ? `${-year} BCE` : String(year);
}

// "3 Dec 2026", from the database's dates
export const formatDate = date => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// one form or a book's list of them: "Novel", ["life_writing", "comics"] -> "Life writing, comics"
export function formatForm(form) {
  const text = [].concat(form).map(f => FORM_NAMES[f] || String(f).replace(/_/g, " ")).join(", ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const FORM_NAMES = { short_stories: "Short stories", general_nonfiction: "General nonfiction" };

// who a book was written for (books.json audience); adult books show nothing
export const AUDIENCE_NAMES = { young_adult: "Young adult", middle_grade: "Middle grade", children: "Children's" };

export { inWords, lowerTerm };

// "Dark academia, psychological fiction": terms as plain text, the first capitalised.
// midSentence = true keeps the first one lowercase too ("mostly existentialist fiction, absurdism").
export function plainList(items, midSentence = false) {
  return items.map((s, i) => (i || midSentence ? lowerTerm(s) : s)).join(", ");
}
// the same as html, with genre names as genreHtml writes them
export const termsHtml = (items, midSentence = false) =>
  items.map((s, i) => genreHtml(s, i || midSentence ? lowerTerm(s) : s)).join(", ");

// Some genres have "fiction" or "nonfiction" at the end only as this site's label: people don't call
// them that, but without it the name would be confusing here ("War fiction" / "War nonfiction").
// On pages that word is smaller and dimmer. Where it's simply part of the name ("Science fiction",
// "Prison fiction") it stays plain (Iram, 25 Dec 2026). The list is dim_names in genres.json.
// Browser tabs, aria-labels and link previews can't dim a word and use the name as it is.
const DIM_NAMES = new Set();
export function setDimNames(genres) {   // data.js calls this once the genre tree is loaded
  const dim = new Set(genres.dim_names || []);
  for (const n of genres.nodes) if (dim.has(n.id)) DIM_NAMES.add(n.name);
}
// text: the name as shown here, e.g. in lowercase
export function genreHtml(name, text = name) {
  if (!DIM_NAMES.has(name)) return esc(text);
  const cut = text.lastIndexOf(" ");
  return `${esc(text.slice(0, cut))} <span class="half">${esc(text.slice(cut + 1))}</span>`;
}

// Titles sort without leading punctuation or "The/A/An": 'Salem's Lot under S, The Road under R.
// Books and Series use the same rule.
export const titleKey = title => title.replace(/^[^\p{L}\p{N}]+/u, "").replace(/^(the|a|an)\s+/i, "");
export const titleCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// A different order every day (the same all day), books with covers first. seedText gives each
// page its own mix (genre pages use the genre id).
export function dailyMix(books, seedText = "") {
  let seed = [...(seedText + new Date().toISOString().slice(0, 10))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return books.map(b => ({ b, k: (b.cover ? 0 : 1) + random() })).sort((x, y) => x.k - y.k).map(x => x.b);
}

// Where a volume sits in its series. The number in the data only orders the volumes;
// readers see "Book 3", "Prequel" (before book 1; "Prequel 1", "Prequel 2" when there are
// several) or "Between books 1 and 2" for in-between numbers. positions = all of the series'.
export function positionLabel(position, positions) {
  if (position < 1) {
    const prequels = positions.filter(p => p < 1).sort((a, b) => a - b);
    return prequels.length > 1 ? `Prequel ${prequels.indexOf(position) + 1}` : "Prequel";
  }
  if (!Number.isInteger(position)) return `Between books ${Math.floor(position)} and ${Math.ceil(position)}`;
  return `Book ${position}`;
}
// The same for volume lists: just the number for whole books ("3 · Title").
export const positionShort = (position, positions) =>
  Number.isInteger(position) && position >= 1 ? String(position) : positionLabel(position, positions);

// The content label: shown under Content notes on the book's own page only (Iram, 18 Dec 2026: under
// covers and in rows it read like a genre)
export const EXPLICIT_LABEL = "Explicit sex";
export const MINORS_LABEL = "Sexual content involving minors";

// One shared term as HTML: a genre the book only has as an influence (not as a genre or a genre's parent)
// is wrapped in <span class="inf">, shown smaller and dimmer than genres; traits and genres stay plain.
const isInfluence = (book, term) => book.genreNames && !TRAIT_NAMES.has(term) && !book.genreNames.has(term);
function termHtml(book, term, text = term) {
  return isInfluence(book, term) ? `<span class="inf">${genreHtml(term, text)}</span>` : genreHtml(term, text);
}

// A series' own genres, then its influences, for rows on series pages (like a book's ownGenreTerms):
// genres any volume has, most common first (up to 3), then influences no volume has as a genre.
// Returns an object bookRow can take in place of a book for the dimming of influences.
export function seriesGenreTerms(db, series) {
  const count = (key) => {
    const n = new Map();
    for (const v of series.volumes) for (const id of db.bookById[v.book_id]?.[key] || []) if (db.genreById[id]) n.set(id, (n.get(id) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  };
  const primary = count("primary");
  const influence = count("influence").filter(id => !primary.includes(id));
  const genreNames = new Set();
  for (const id of primary) for (const g of lineage(db.genreById, id).keys()) genreNames.add(db.genreById[g].name);
  // capped at 6, the most a book can show (3 genres, 3 influences)
  return { genreNames, terms: [...primary.slice(0, 3), ...influence].slice(0, 6).map(id => db.genreById[id].name) };
}

// A line of terms (genres plain, influences dimmer), first one capitalised as in bookRow.
export const termLine = (owner, terms) => terms.map((t, i) => termHtml(owner, t, i ? lowerTerm(t) : t)).join(", ");

// One book as a row: cover, title, author and year, then an optional line of shared terms.
// options.author = false leaves the author out (author pages), a text replaces it; options.tagline = true adds the tagline.
export function bookRow(book, terms = null, extra = "", options = {}) {
  const { author = true, tagline = false, prefix = "" } = options;   // prefix: e.g. "1" or "Prequel" in volume lists
  return `
    <a class="row${tagline ? " big" : ""}" href="${bookUrl(book)}" data-book="${book.id}">
      ${smallCover(book)}
      <div>
        ${prefix ? `<span class="pos">${esc(prefix)} ·</span> ` : ""}<span class="t">${esc(book.title)}</span> <span class="muted">${author ? `${esc(author === true ? book.author : author)}, ` : ""}${formatYear(book.year)}<span class="read-mark"></span></span>
        ${tagline ? `<div class="tagline">${esc(book.tagline)}</div>` : ""}
        ${terms && terms.length ? `<div class="why">${terms.map((t, i) => termHtml(book, t, i ? lowerTerm(t) : t)).join(", ")}</div>` : ""}
        ${extra}
      </div>
    </a>`;
}

// One book in the List layout of Books: cover, title, "author, year", its genres then influences
// (dimmer); left and right are optional html (charts.js rankCell / chartScore under Highest rated).
export function bookListRow(book, left = "", right = "") {
  const terms = book.ownGenreTerms || [];
  const year = formatYear(book.year);
  return `
    <a class="row lrow${left ? " ranked" : ""}" href="${bookUrl(book)}">${left}
      ${smallCover(book)}
      <div>
        <span class="t">${esc(book.title)}</span>
        <div class="muted">${esc(book.author)}${year ? `, ${year}` : ""}</div>
        ${terms.length ? `<div class="why">${terms.map(t => termHtml(book, t)).join(" · ")}</div>` : ""}
      </div>${right}
    </a>`;
}

// One book as a cover with title and author underneath (strips and grids).
// Under a cover only genres are shown, never traits: up to `max` (2 by default), joined with " · ";
// influences come out dimmer (termHtml).
const TRAIT_NAMES = new Set(Object.values(METRIC_TERMS).flatMap(t => [t.high, t.low]));
// badge: html laid over the cover's bottom-right corner (charts.js chartBadge, Highest rated only)
export function bookTile(book, terms = null, max = 2, badge = "") {
  const genres = (terms || []).filter(t => !TRAIT_NAMES.has(t)).slice(0, max);
  return `
    <a href="${bookUrl(book)}">
      ${badge ? `<span class="cover-wrap">${cover(book)}${badge}</span>` : cover(book)}
      <span class="t">${esc(book.title)}</span>
      <span class="s">${esc(book.author)}</span>
      ${genres.length ? `<span class="s">${genres.map(g => termHtml(book, g)).join(" · ")}</span>` : ""}
    </a>`;
}

// Link previews: once a book, series, author, genre or list page knows its item, the address bar
// shows that item's share page (book-38.html, from scripts/share_pages.py), so a link copied from
// there previews with the item's own title and cover. Same folder, so relative links keep working;
// the page has already read its ?id= by then.
export function showShareAddress(name) {
  if (location.search) history.replaceState(history.state, "", name + location.hash);
}

// For pages whose book, series, author, list, genre or reader doesn't exist:
// throw new NotFound("This book isn't in the catalogue.", "Book not found")
export class NotFound extends Error {
  constructor(message, title = "Not found") { super(message); this.title = title; }
}

export function showError(container, error) {
  if (error instanceof NotFound) {
    document.title = `${error.title} · incunable`;
    container.innerHTML = `<h1>${esc(error.title)}</h1><p class="lead muted">${esc(error.message)} <a href="index.html">Back to the front page</a></p>`;
    return;
  }
  // the browsers' own words for a lost connection: "Failed to fetch", "NetworkError ...", "Load failed"
  container.innerHTML = `<p class="notice">${/failed to fetch|networkerror|load failed/i.test(error.message)
    ? "Couldn't reach the server. Check your connection and reload the page." : `Something went wrong: ${esc(error.message)}`}</p>`;
  console.error(error);
}

// The page numbers under Books and Series
// 1 2 3 … 9 10 11 … 21, with the current page highlighted
export function pagerHtml(current, total) {
  const nums = [...new Set([1, 2, current - 1, current, current + 1, total - 1, total])]
    .filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
  let html = `<button class="pg" data-p="${current - 1}" ${current === 1 ? "disabled" : ""}>‹ Previous</button>`;
  nums.forEach((n, i) => {
    if (i && n - nums[i - 1] > 1) html += `<span class="gap">…</span>`;
    html += `<button class="pg${n === current ? " on" : ""}" data-p="${n}" ${n === current ? 'aria-current="page"' : ""}>${n}</button>`;
  });
  return html + `<button class="pg" data-p="${current + 1}" ${current === total ? "disabled" : ""}>Next ›</button>`;
}

// One trait in a book's, series' or author's panel: a line between the two opposite words with a dot where the book
// sits, the word that fits bright. trait: from engine.js bookTraits. Screen readers only get the word that fits.
export function traitScale(trait) {
  const at = Math.round(Math.min(96, Math.max(4, trait.at * 100)));
  const word = (text, fits) =>
    `<span class="${fits ? "fits" : "other"}${text.length > 16 ? " long" : ""}"${fits ? "" : ' aria-hidden="true"'}>${esc(text)}</span>`;
  return `<span class="trait">${word(trait.ends[0], !trait.high)}<span class="scale" aria-hidden="true"><i style="left:${at}%"></i></span>${word(trait.ends[1], trait.high)}</span>`;
}
