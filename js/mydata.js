// mydata.js - "Download my data" in Settings (GDPR, decided 18 Dec 2026): everything the signed-in
// reader created, in one JSON file, with book titles added so it reads on its own.
// Reports a reader filed aren't included: the database lets only moderators read reports.

import { supabase } from "./auth.js";
import { allRows } from "./ratings.js";
import { loadData } from "./data.js";

// If any part can't be fetched there is no file: one with gaps would look complete.

// every row, past Supabase's 1,000-row pages (an import can bring thousands of ratings);
// pages follow the second column, which is unique per reader in every table asked for here
const rows = (table, columns, me) =>
  allRows((from, to) => supabase.from(table).select(columns).eq("user_id", me.id).order(columns.split(",")[1].trim()).range(from, to));

// the volume tables are newer than the rest: until supabase/update-volumes.sql is run there's nothing in them to give
const ifThere = asking => asking.catch(e => {
  if (/PGRST205|42P01/.test(e?.code || "") || /does not exist|could not find the table/i.test(e?.message || "")) return [];
  throw e;
});

export async function myData(me) {
  const [db, ratings, reviews, comments, votes, favourites, wants, read, lists, listComments, listVotes, volumeRatings, upTo] = await Promise.all([
    loadData(),
    rows("ratings", "user_id, book_id, stars, updated_at", me),
    rows("reviews", "user_id, id, book_id, body, has_spoilers, created_at, edited_at, hidden", me),
    rows("comments", "user_id, id, book_id, body, has_spoilers, created_at, hidden", me),
    rows("review_votes", "user_id, review_id, value", me),
    rows("favourites", "user_id, book_id, position", me),
    rows("want_to_read", "user_id, book_id, created_at", me),
    rows("read_books", "user_id, book_id, created_at", me),
    rows("reader_lists", "user_id, id, title, description, created_at, updated_at, hidden", me),
    rows("list_comments", "user_id, id, list_id, body, created_at, hidden", me),
    rows("list_votes", "user_id, list_id", me),
    ifThere(allRows((from, to) => supabase.from("volume_ratings").select("user_id, book_id, part, stars, created_at").eq("user_id", me.id).order("book_id").order("part").range(from, to))),
    ifThere(rows("read_up_to", "user_id, book_id, volume, created_at", me)),
  ]);
  const matches = await import("./matches.js").then(M => M.myMatches(me));
  const suggestions = await import("./suggest.js").then(S => S.mySuggestions(me));
  const ownLists = lists.filter(l => l.user_id === me.id);
  const listBooks = ownLists.length
    ? await allRows((from, to) => supabase.from("list_books").select("id, list_id, book_id, series_id, position, note").in("list_id", ownLists.map(l => l.id))
        .order("list_id").order("id").range(from, to))
    : [];
  // the database already only returns this reader's rows; the filter is a second safeguard
  const mine = list => list.filter(r => r.user_id === me.id).map(({ user_id, ...rest }) => rest);
  const book = id => { const b = db.bookById[id]; return b ? { title: b.title, author: b.author } : { title: null, author: null }; };
  return {
    about: "Everything you created on incunable (ambushiram.github.io/recto), as of the date in the file name. " +
      "Ratings are in stars (0.5-5). Book ids match the site's addresses (book.html?id=38).",
    exported_at: new Date().toISOString(),
    account: { username: me.username, email: me.email, created_at: me.created_at,
               ratings_public: me.ratings_public, similar_readers: me.similar_readers },
    favourites: mine(favourites).sort((a, b) => a.position - b.position).map(f => ({ position: f.position, book_id: f.book_id, ...book(f.book_id) })),
    ratings: mine(ratings).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(r => ({ book_id: r.book_id, ...book(r.book_id), stars: r.stars / 2, rated_at: r.updated_at })),
    reviews: mine(reviews).map(r => ({ book_id: r.book_id, ...book(r.book_id), text: r.body, spoilers: r.has_spoilers,
      written_at: r.created_at, edited_at: r.edited_at, hidden_by_moderator: r.hidden })),
    book_comments: mine(comments).map(c => ({ book_id: c.book_id, ...book(c.book_id), text: c.body, spoilers: c.has_spoilers,
      written_at: c.created_at, hidden_by_moderator: c.hidden })),
    want_to_read: mine(wants).map(w => ({ book_id: w.book_id, ...book(w.book_id), added_at: w.created_at })),
    read_not_rated: mine(read).filter(r => !ratings.some(x => x.user_id === me.id && x.book_id === r.book_id))
      .map(r => ({ book_id: r.book_id, ...book(r.book_id), marked_at: r.created_at })),
    volume_ratings: mine(volumeRatings).map(r => ({ book_id: r.book_id, ...book(r.book_id), volume: r.part, stars: r.stars / 2, rated_at: r.created_at })),
    read_up_to_volume: mine(upTo).map(r => ({ book_id: r.book_id, ...book(r.book_id), volume: r.volume, set_at: r.created_at })),
    review_votes: mine(votes).map(v => ({ review_id: v.review_id, vote: v.value > 0 ? "up" : "down" })),
    lists: mine(ownLists).map(l => ({ list_id: l.id, title: l.title, description: l.description, made_at: l.created_at,
      updated_at: l.updated_at, hidden_by_moderator: l.hidden,
      books: listBooks.filter(b => b.list_id === l.id).sort((a, b) => a.position - b.position)
        .map(b => b.series_id != null ? { series_id: b.series_id, series: db.seriesById[b.series_id]?.name ?? null, note: b.note }
          : { book_id: b.book_id, ...book(b.book_id), note: b.note }) })),
    list_comments: mine(listComments).map(c => ({ list_id: c.list_id, text: c.body, written_at: c.created_at, hidden_by_moderator: c.hidden })),
    list_upvotes: mine(listVotes).map(v => ({ list_id: v.list_id })),
    reader_matches: matches.map(m => ({ place: m.rank, username: m.username, books_in_common: m.shared, worked_out_at: m.computed_at })),
    suggestions: suggestions.map(s => ({ kind: s.kind, title: s.title, author: s.author, note: s.note, status: s.status, reason: s.reason, from_import: !!s.from_import, suggested_at: s.created_at, decided_at: s.decided_at })),
  };
}

// builds the file and hands it to the browser as a download
export async function downloadMyData(me) {
  const data = await myData(me);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `incunable-data-${me.username}-${data.exported_at.slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
