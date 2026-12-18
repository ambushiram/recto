// matches.js - Readers like you on your own profile (notes/2026-12-18-readers-like-you-design.md, t40).
// The matches themselves are worked out every night by scripts/match_readers.py into reader_matches,
// which only its owner can read. Nothing here reads a hidden rating: shared favourites are worked out
// only for matches whose ratings are public.

import { supabase } from "./auth.js";

export const MATCH_MIN_RATINGS = 20;   // same as MIN_RATINGS in scripts/match_readers.py

// your matches, best first: [{ id, username, ratings_public, shared, rank, computed_at }] (throws if the table isn't there)
export async function myMatches(me) {
  const { data, error } = await supabase.from("reader_matches").select("match_id, rank, shared, computed_at").eq("user_id", me.id);
  if (error) throw error;
  if (!data || !data.length) return [];
  const { data: people, error: e2 } = await supabase.from("profiles").select("id, username, ratings_public").in("id", data.map(r => r.match_id));
  if (e2) throw e2;
  const byId = new Map((people || []).map(p => [p.id, p]));
  return data.filter(r => byId.has(r.match_id))
    .map(r => ({ id: r.match_id, username: byId.get(r.match_id).username, ratings_public: byId.get(r.match_id).ratings_public,
                 shared: r.shared, rank: r.rank, computed_at: r.computed_at }))
    .sort((a, b) => a.rank - b.rank);
}

// book ids both readers rated 3.5+ stars and at or above their own average, highest combined first
export function sharedFavourites(mine, theirs, n = 3) {
  const avg = rows => rows.reduce((t, r) => t + r.stars, 0) / (rows.length || 1);
  const myAvg = avg(mine), theirAvg = avg(theirs);
  const their = new Map(theirs.map(r => [r.book_id, r.stars]));
  const liked = (stars, mean) => stars >= 7 && stars >= mean;
  return mine.filter(r => their.has(r.book_id) && liked(r.stars, myAvg) && liked(their.get(r.book_id), theirAvg))
    .sort((a, b) => (b.stars + their.get(b.book_id)) - (a.stars + their.get(a.book_id)) || a.book_id - b.book_id)
    .slice(0, n).map(r => r.book_id);
}
