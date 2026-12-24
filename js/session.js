// session.js - two questions every page asks at once, answered without loading the Supabase library
// (60 KB, js/supabase-lib.js): is someone signed in on this browser, and is the closed beta on?

import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// supabase-js keeps the sign-in in localStorage under this name (its default). Only says that one is
// kept here; whether it's still good is for auth.js to find out.
const SIGN_IN = `sb-${new URL(SUPABASE_URL).host.split(".")[0]}-auth-token`;
export function mayBeSignedIn() {
  try { return !!localStorage.getItem(SIGN_IN); } catch { return true; }
}
// the username chosen at sign-up, kept with the sign-in: enough to show at once, while auth.js asks for the profile
export function nameAtSignUp() {
  try { return JSON.parse(localStorage.getItem(SIGN_IN)).user.user_metadata.username || null; } catch { return null; }
}

// stamp.py has every page fetch exactly this address while it's still reading the <head>, so the answer is
// usually there by the time this asks. Plain GET with the public key in the address: with headers
// the browser would have to ask the server for permission first, one more trip.
export const CLOSED_BETA_URL = `${SUPABASE_URL}/rest/v1/rpc/closed_beta?apikey=${SUPABASE_KEY}`;

// Rows anyone may read, for signed-out visitors: readPublic("book_stats?select=*&book_id=eq.38")
export async function readPublic(query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${query}&apikey=${SUPABASE_KEY}`);
  if (!response.ok) throw new Error(`The account service answered ${response.status}`);
  return response.json();
}

// true or false; throws if the account service can't be reached. Any other answer counts as closed.
export async function closedBetaNow() {
  const response = await fetch(CLOSED_BETA_URL);
  return !response.ok || await response.json().catch(() => true) !== false;
}
