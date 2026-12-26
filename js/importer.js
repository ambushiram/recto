// importer.js - importing ratings from a CSV file another book site exported (Settings > Your data).
// Decided 18 Dec 2026: up to 3,000 ratings per import, once a week (the database function
// import_ratings checks both); books on a "to-read" shelf go to Want to read. Ratings already on
// incunable are kept. Never name the other sites on the page.

import { fold, bylineNames } from "./ui.js";

// RFC 4180-style CSV: commas, "quoted fields", "" inside quotes, line breaks inside quotes
export function parseCsv(text) {
  const rows = []; let row = [], field = "", quoted = false;
  text = String(text).replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ""));
}

// The common export layouts, by column name (lower case). The first name found wins.
const COLUMNS = {
  title: ["title"],
  author: ["author", "authors", "author(s)"],
  stars: ["my rating", "star rating", "rating", "my rating (0-5)"],
  shelf: ["exclusive shelf", "read status", "shelf", "status"],
};

// rows -> [{ title, author, stars (1-10 or null), shelf: "read" | "to-read" | other }]
export function readExport(rows) {
  const head = (rows[0] || []).map(h => h.trim().toLowerCase());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, names.map(n => head.indexOf(n)).find(i => i >= 0) ?? -1]));
  if (col.title < 0 || col.author < 0) throw new Error("This file has no title and author columns. Choose the CSV file the other site exported.");
  return rows.slice(1).map(r => {
    const raw = parseFloat((r[col.stars] || "").replace(",", "."));
    const stars = raw > 0 ? Math.min(10, Math.max(1, Math.round(raw * 2))) : null;   // 0-5, any steps -> half stars
    const shelf = (r[col.shelf] || "").trim().toLowerCase().replace(/\s+/g, "-");
    return { title: (r[col.title] || "").trim(), author: (r[col.author] || "").split(/[,;&]| and /)[0].trim(), stars, shelf };
  }).filter(e => e.title);
}

// "Dune (Dune, #1)" -> "dune"; "The Stranger: a novel" -> "stranger"
const titleKey = t => fold(t).replace(/\s*\([^)]*#[^)]*\)\s*$/, "").replace(/\s*[:(].*$/, "")
  .replace(/^(the|a|an)\s+/, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
const surname = a => fold(a).replace(/\b(jr|sr|ii|iii)\.?$/, "").replace(/[^a-z\s-]/g, " ").trim().split(/\s+/).pop() || "";

// is this one of the book's authors? Books without a named author go by "Anonymous", "Unknown" or "Various"
const writtenBy = (db, book, name) => !!name && (db.people.pages[book.people[0].key]?.gathers
  ? ["anonymous", "unknown", "various", "authors"].includes(name) : bylineNames(book.author).some(n => surname(n) === name));

// entries -> { ratings: [{ book_id, stars }], wants: [book_id], unmatched: [entry], found: [{ entry, book }] }
// A book matches when the title (without series or subtitle) is the same and the author's surname
// matches any of its authors'; same title by someone else stays unmatched rather than guessing.
export function matchBooks(db, entries) {
  const byTitle = new Map();
  for (const b of db.books) {
    const k = titleKey(b.title);
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k).push(b);
  }
  const ratings = new Map(), wants = new Set(), unmatched = [], found = [];
  for (const e of entries) {
    const book = (byTitle.get(titleKey(e.title)) || []).find(b => writtenBy(db, b, surname(e.author)));
    if (!book) { unmatched.push(e); continue; }
    found.push({ entry: e, book });
    if (e.stars) ratings.set(book.id, e.stars);
    else if (e.shelf === "to-read" || e.shelf === "want-to-read") wants.add(book.id);
  }
  for (const id of ratings.keys()) wants.delete(id);
  return { ratings: [...ratings].map(([book_id, stars]) => ({ book_id, stars })), wants: [...wants], unmatched, found };
}

// Books the file has and incunable doesn't, ready for "Suggest these" (at most 500, rated ones first,
// each once). "The Way of Kings (The Stormlight Archive, #1)" goes as the title with the series as a note,
// so the same book from several readers counts as one.
export const MISSING_MAX = 500;
export function missingBooks(unmatched) {
  const seen = new Set();
  return [...unmatched].sort((a, b) => (b.stars ? 1 : 0) - (a.stars ? 1 : 0)).flatMap(e => {
    const [, title, series] = /^(.+?)\s*\(([^)]*#[^)]*)\)\s*$/.exec(e.title) || [null, e.title, ""];
    const key = `${titleKey(title)}|${surname(e.author)}`;
    if (!e.author || seen.has(key)) return [];
    seen.add(key);
    return [{ title: title.slice(0, 300), author: e.author.slice(0, 200), note: series.slice(0, 200) }];
  }).slice(0, MISSING_MAX);
}
