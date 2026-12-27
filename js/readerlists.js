// readerlists.js - lists readers make (notes/2026-12-18-reader-lists-design.md). Lists are public;
// other readers can upvote them (only the count shows) and comment. The database enforces every
// rule (who may make lists, 30 per reader, 250 books, 20 comments a day); this file only asks.

import { supabase, myProfile } from "./auth.js";
import { reviewBlockers } from "./reviews.js";
import { allRows } from "./ratings.js";

export const LIST_MAX = 30, LIST_BOOKS_MAX = 250, TITLE_MAX = 100, DESC_MAX = 1000, NOTE_MAX = 300, LIST_COMMENT_MAX = 1500;
const check = ({ data, error }) => { if (error) throw error; return data; };

// every visible list, or only one reader's: id, user_id, username, title, description, created_at, updated_at, books,
// first_books, votes
export const overview = (username = null) => allRows((from, to) => {
  const lists = supabase.rpc("list_overview").order("id").range(from, to);
  return username == null ? lists : lists.eq("username", username);
});

// one list with its books in order and its owner's username (null if there's no such list)
export async function getList(id) {
  const list = check(await supabase.from("reader_lists").select("*").eq("id", id).maybeSingle());
  if (!list) return null;
  const [books, owner] = await Promise.all([
    supabase.from("list_books").select("id, book_id, series_id, position, note").eq("list_id", id).order("position").then(check),
    supabase.from("profiles").select("id, username").eq("id", list.user_id).maybeSingle().then(check),
  ]);
  return { ...list, books: books.sort((a, b) => a.position - b.position), username: owner?.username || "deleted" };
}

// what stops this reader making a list (empty = may): the review bar, plus the 30-list cap
export async function listBlockers(me, ownCount) {
  const blockers = await reviewBlockers(me);
  if (ownCount >= LIST_MAX) blockers.push(`you have fewer than ${LIST_MAX} lists`);
  return blockers;
}

export async function createList(title, description) {
  const me = await myProfile();
  return check(await supabase.from("reader_lists").insert({ user_id: me.id, title: title.trim(), description: description.trim() }).select().single());
}
export const saveList = async (id, changes) => check(await supabase.from("reader_lists").update(changes).eq("id", id));
export const deleteList = async id => check(await supabase.from("reader_lists").delete().eq("id", id));

// An entry is a book ({ book_id }) or a whole series ({ series_id }); returns the new row
export const addEntry = async (listId, what, position) =>
  check(await supabase.from("list_books").insert({ list_id: listId, ...what, position, note: "" }).select("id, book_id, series_id, position, note").single());
export const removeEntry = async (listId, entry) =>
  check(await supabase.from("list_books").delete().eq("list_id", listId).eq("id", entry.id));
export const setNote = async (listId, entry, note) =>
  check(await supabase.from("list_books").update({ note: note.trim() }).eq("list_id", listId).eq("id", entry.id));
// swap two neighbours' positions
export async function swapEntries(listId, a, b) {
  await Promise.all([
    supabase.from("list_books").update({ position: b.position }).eq("list_id", listId).eq("id", a.id).then(check),
    supabase.from("list_books").update({ position: a.position }).eq("list_id", listId).eq("id", b.id).then(check),
  ]);
  [a.position, b.position] = [b.position, a.position];
}

export const voteCount = async id => Number(check(await supabase.rpc("list_votes_count", { lid: id })) || 0);
export async function myVote(id) {
  const me = await myProfile();
  if (!me) return false;
  return check(await supabase.from("list_votes").select("list_id").eq("user_id", me.id).eq("list_id", id)).length > 0;
}
export async function setVote(id, on) {
  const me = await myProfile();
  check(on ? await supabase.from("list_votes").upsert({ user_id: me.id, list_id: id }, { onConflict: "user_id,list_id", ignoreDuplicates: true })
           : await supabase.from("list_votes").delete().eq("user_id", me.id).eq("list_id", id));
}

// newest first, with usernames
export async function listComments(id, limit = 100) {
  const rows = check(await supabase.from("list_comments").select("*").eq("list_id", id).order("created_at", { ascending: false }).limit(limit));
  const ids = [...new Set(rows.map(r => r.user_id))];
  const names = ids.length ? check(await supabase.from("profiles").select("id, username").in("id", ids)) : [];
  const byId = Object.fromEntries(names.map(p => [p.id, p.username]));
  return rows.map(r => ({ ...r, username: byId[r.user_id] || "deleted" }));
}
export async function addListComment(id, body) {
  const me = await myProfile();
  const { error } = await supabase.from("list_comments").insert({ list_id: id, user_id: me.id, body: body.trim() });
  if (error) {
    if (/row-level security|violates/i.test(error.message)) throw new Error("You've written a lot of comments today. Try again tomorrow.");
    throw error;
  }
}
export const deleteListComment = async id => check(await supabase.from("list_comments").delete().eq("id", id));
