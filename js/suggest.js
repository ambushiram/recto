// suggest.js - suggestions from readers (18 Dec 2026): missing books and series, ideas for the site.
// Table public.suggestions (supabase/update-suggest-and-filter.sql): readers see only their own,
// moderators see all and decide. Used by suggest.html, Settings, mod.html and "Download my data".
// Corrections to a book aren't suggestions: they go to the book's report box (moderation.js).

import { supabase } from "./auth.js";
import { esc, fold, titleKey, bookUrl, seriesUrl, bylineNames } from "./ui.js";
import { allRows } from "./ratings.js";

export const KINDS = { book: "Book", series: "Series", idea: "Idea", other: "Other" };

// a title or name for comparing: accents, case, punctuation and a leading The/A/An ignored
const key = t => fold(titleKey(String(t || ""))).replace(/[^\p{L}\p{N}]+/gu, "");
// an author for comparing: the surname (last word) is enough, so "Camus" finds Albert Camus
const surname = a => fold(a).split(/[\s.]+/).filter(Boolean).pop() || "";
// matches when any of a book's authors is one of the names given
const sameAuthor = (a, b) => bylineNames(b).some(name => bylineNames(a).some(given => surname(given) === surname(name)));

// the book or series already on incunable that this suggestion names, or null
export function findInCatalogue(db, kind, title, author) {
  const k = key(title);
  if (!k) return null;
  if (kind === "series") return db.series.find(s => key(s.name) === k
    && (!author || s.volumes.some(v => sameAuthor(author, db.bookById[v.book_id]?.author || "")))) || null;
  return db.books.find(b => key(b.title) === k && (!author || sameAuthor(author, b.author))) || null;
}
export const catalogueUrl = (kind, item) => kind === "series" ? seriesUrl(item) : bookUrl(item);

// how many readers have suggested this book or series already (waiting or accepted)
export async function suggestedCount(kind, title, author) {
  const { data, error } = await supabase.rpc("suggested_count", { what: kind, t: title, a: author });
  if (error) throw error;
  return data || 0;
}

export async function sendSuggestion(me, s) {
  const book = s.kind === "book" || s.kind === "series";   // ideas never carry a title typed before switching
  const { error } = await supabase.from("suggestions").insert({
    user_id: me.id, kind: s.kind, title: book ? (s.title || "").trim() : "", author: book ? (s.author || "").trim() : "", note: (s.note || "").trim() });
  if (error) {
    if (/row-level security/i.test(error.message))
      throw new Error("That couldn't be sent. You can send 10 suggestions a day, and suggesting books or series needs an account at least 3 days old with 5 ratings.");
    throw error;
  }
}

// the books a reader's import file had and incunable doesn't, in one call (importer.js missingBooks;
// the database allows 500 a week and leaves out ones suggested before). Returns how many were added.
export async function suggestMissing(items) {
  const { data, error } = await supabase.rpc("suggest_missing", { items });
  if (error) throw error;
  return data || 0;
}

const COLS = "*";   // every column here is one the reader or moderator may see; from_import is new since 26 Dec 2026
const newestFirst = rows => rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);

export async function mySuggestions(me) {
  return newestFirst(await allRows((from, to) => supabase.from("suggestions").select(COLS).eq("user_id", me.id)
    .order("created_at", { ascending: false }).order("id").range(from, to)));
}

// only while it's waiting (the database's rule); 0 rows back = a moderator decided it meanwhile
export async function takeBack(id) {
  const { data, error } = await supabase.from("suggestions").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || !data.length) throw new Error("This has already been decided, so it can't be taken back. Reload to see how.");
}

// everything from imports that's still waiting
export async function takeBackImported(me) {
  const { error } = await supabase.from("suggestions").delete().eq("user_id", me.id).eq("from_import", true).eq("status", "waiting");
  if (error) throw error;
}

// what a suggestion is about, as one line ("Dune by Frank Herbert", "Idea: ...")
export function what(s) {
  if (s.kind === "book" || s.kind === "series") return `${esc(s.title)} <span class="muted">by ${esc(s.author)}</span>`;
  const t = s.note.length > 160 ? s.note.slice(0, 160) + "…" : s.note;
  return `${KINDS[s.kind]}: ${esc(t)}`;
}

// the reader's view of where a suggestion stands
export function statusHtml(db, s) {
  const found = (s.kind === "book" || s.kind === "series") && db ? findInCatalogue(db, s.kind, s.title, s.author) : null;
  const link = label => found ? `<a href="${catalogueUrl(s.kind, found)}">${label}</a>` : label;
  if (s.status === "waiting") return "Waiting";
  if (s.status === "turned_down") return `Turned down${s.reason ? `: ${esc(s.reason)}` : ""}`;
  if (s.status === "already_there") return link("Already on incunable");
  if (s.kind === "idea" || s.kind === "other") return "Accepted";
  return found ? link("Added") : "Accepted: it'll be added with the next batch of books.";
}

// ---- moderators

export async function suggestionsFor(statuses) {
  return allRows((from, to) => supabase.from("suggestions").select(COLS).in("status", statuses).order("created_at").order("id").range(from, to));
}

// waiting suggestions, the same book or series from several readers as one case, most asked for first
export function groupSuggestions(rows) {
  const groups = new Map();
  for (const s of rows) {
    const k = s.kind === "book" || s.kind === "series" ? `${s.kind}|${key(s.title)}|${surname(s.author)}` : `one|${s.id}`;
    if (!groups.has(k)) groups.set(k, { first: s, items: [] });
    groups.get(k).items.push(s);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.first.created_at.localeCompare(b.first.created_at));
}

// { id: username } for the readers behind some suggestions
export async function usernames(ids) {
  if (!ids.length) return {};
  const { data, error } = await supabase.from("profiles").select("id, username").in("id", ids);
  if (error) throw error;
  return Object.fromEntries((data || []).map(p => [p.id, p.username]));
}

export async function decide(ids, status, reason = "") {
  for (let i = 0; i < ids.length; i += 100) {   // a request's address only holds so many ids
    const { error } = await supabase.from("suggestions").update(status === "turned_down" ? { status, reason } : { status }).in("id", ids.slice(i, i + 100));
    if (error) throw error;
  }
}

// accepted suggestions not on incunable yet (the same one from several readers once)
export function notYetAdded(db, rows, kind) {
  const seen = new Set();
  return rows.filter(s => s.status === "accepted" && s.kind === kind && !findInCatalogue(db, s.kind, s.title, s.author))
    .filter(s => { const k = `${key(s.title)}|${surname(s.author)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// accepted books not on incunable yet, as lines for data/books.csv (title,author,series,series_number,form;
// "choose" lets the scorer pick the form). Series are several books each: they're listed apart.
export function csvLines(db, rows) {
  const cell = v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  return notYetAdded(db, rows, "book").map(s => `${cell(s.title)},${cell(s.author)},,,choose`);
}
