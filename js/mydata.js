// mydata.js - "Download my data" in Settings (GDPR, decided 18 Dec 2026): everything the signed-in
// reader created, in one JSON file, with book titles added so it reads on its own.
// Reports a reader filed aren't included: the database lets only moderators read reports.

import { supabase } from "./auth.js";
import { loadData } from "./data.js";

const rows = async (table, columns, me) => {
  const { data, error } = await supabase.from(table).select(columns).eq("user_id", me.id);
  if (error) throw error;
  return data || [];
};

export async function myData(me) {
  const [db, ratings, reviews, comments, votes, favourites, wants] = await Promise.all([
    loadData(),
    rows("ratings", "user_id, book_id, stars, updated_at", me),
    rows("reviews", "user_id, id, book_id, body, has_spoilers, created_at, edited_at, hidden", me),
    rows("comments", "user_id, id, book_id, body, has_spoilers, created_at, hidden", me),
    rows("review_votes", "user_id, review_id, value", me),
    rows("favourites", "user_id, book_id, position", me),
    rows("want_to_read", "user_id, book_id, created_at", me).catch(() => []),   // before the list existed
  ]);
  // the database already only returns this reader's rows; the filter is a second safeguard
  const mine = list => list.filter(r => r.user_id === me.id).map(({ user_id, ...rest }) => rest);
  const book = id => { const b = db.bookById[id]; return b ? { title: b.title, author: b.author } : { title: null, author: null }; };
  return {
    about: "Everything you created on recto (ambushiram.github.io/recto), as of the date in the file name. " +
      "Ratings are in stars (0.5-5). Book ids match the site's addresses (book.html?id=38).",
    exported_at: new Date().toISOString(),
    account: { username: me.username, email: me.email, created_at: me.created_at,
               ratings_public: me.ratings_public, similar_readers: me.similar_readers },
    favourites: mine(favourites).sort((a, b) => a.position - b.position).map(f => ({ position: f.position, book_id: f.book_id, ...book(f.book_id) })),
    ratings: mine(ratings).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(r => ({ book_id: r.book_id, ...book(r.book_id), stars: r.stars / 2, rated_at: r.updated_at })),
    reviews: mine(reviews).map(r => ({ book_id: r.book_id, ...book(r.book_id), text: r.body, spoilers: r.has_spoilers,
      written_at: r.created_at, edited_at: r.edited_at, hidden_by_moderator: r.hidden })),
    chat_messages: mine(comments).map(c => ({ book_id: c.book_id, ...book(c.book_id), text: c.body, spoilers: c.has_spoilers,
      written_at: c.created_at, hidden_by_moderator: c.hidden })),
    want_to_read: mine(wants).map(w => ({ book_id: w.book_id, ...book(w.book_id), added_at: w.created_at })),
    review_votes: mine(votes).map(v => ({ review_id: v.review_id, vote: v.value > 0 ? "up" : "down" })),
  };
}

// builds the file and hands it to the browser as a download
export async function downloadMyData(me) {
  const data = await myData(me);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `recto-data-${me.username}-${data.exported_at.slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
