// auth.js - accounts: the Supabase connection, sign-up, sign-in, the signed-in reader's profile.
// Pages import what they need from here; layout.js uses it for the header link.

import { createClient } from "./supabase-lib.js";   // supabase-js 2.120.0, kept on incunable (see that file)
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// says so when something was saved, so pages opened ahead of a click with the old state are dropped (ahead.js)
const fetchAndTell = async (address, options = {}) => {
  const answer = await fetch(address, options);
  const reads = /\/auth\/v1\/token|\/rpc\/(?!import_ratings)/.test(address);
  if (!["GET", "HEAD"].includes(options.method || "GET") && !reads) document.dispatchEvent(new Event("reader-saved"));
  return answer;
};
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: fetchAndTell } });

// full address of a page next to this one, for links in emails (confirmation, password reset)
export const here = page => new URL(page, location.href).href;

let cached;
// the signed-in reader's profile row, or null when signed out. Throws if the server can't say, so a
// reader isn't taken for signed out because of a hiccup; the next call asks again.
export function myProfile() {
  const asked = cached ??= askProfile();
  asked.catch(() => { if (cached === asked) cached = undefined; });
  return asked;
}
async function askProfile() {
  const { data: { session }, error: noAnswer } = await supabase.auth.getSession();
  if (noAnswer?.name === "AuthRetryableFetchError") throw noAnswer;   // renewing the sign-in failed, it hasn't ended
  if (!session) return null;
  // private fields (settings, moderator, ban) only come through my_profile() (supabase/update-privacy.sql)
  const { data, error } = await supabase.rpc("my_profile").maybeSingle();
  if (error) throw error;
  return data ? { ...data, email: session.user.email } : null;
}
// just the signed-in reader's id (null when signed out), known without asking the server
export async function myId() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user.id ?? null;
}
export function forgetProfile() { cached = undefined; }

export async function usernameFree(name) {
  const { data, error } = await supabase.rpc("username_available", { name });
  if (error) throw error;
  return data;
}

// the closed beta (update-closed-beta.sql): true while sign-ups need an invite code. Any answer
// but a clear "no" counts as yes, like the database does.
export async function closedBeta() {
  const { data, error } = await supabase.rpc("closed_beta");
  return error ? true : data !== false;
}
export async function inviteOk(code) {
  const { data, error } = await supabase.rpc("invite_ok", { code });
  if (error) throw error;
  return data === true;
}

export async function signUp(email, password, username, invite = "") {
  const { error } = await supabase.auth.signUp({
    email, password,
    options: { data: invite ? { username, invite } : { username }, emailRedirectTo: here("account.html?mode=confirmed") },
  });
  if (error) throw error;
}

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  forgetProfile();
  if (error) throw error;
}

export async function signOut() {
  await supabase.auth.signOut();
  forgetProfile();
  try { localStorage.removeItem("recto-beta"); } catch {}   // gate.js: this browser no longer has a tester
}

export async function sendPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: here("account.html?mode=newpassword") });
  if (error) throw error;
}

export async function setPassword(password) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export async function saveSettings(id, changes) {
  const { error } = await supabase.from("profiles").update(changes).eq("id", id);
  forgetProfile();
  if (error) throw error;
}

export async function deleteAccount() {
  const { error } = await supabase.rpc("delete_my_account");
  if (error) throw error;
  await signOut();
}

// Supabase's English error messages, in incunable's words
export function explain(error) {
  const m = String(error?.message || error || "");
  if (/invalid login credentials/i.test(m)) return "The email or password is wrong.";
  if (/email not confirmed/i.test(m)) return "Confirm your email first: open the link in the email we sent you.";
  if (/signups? not allowed|signup.*disabled/i.test(m)) return "New accounts can't be made at the moment. Try again later.";
  if (/database error saving new user|invite code is needed/i.test(m)) return "The account couldn't be made. Try another username, or check your invite code if you have one.";
  if (/already registered|already been registered/i.test(m)) return "There's already an account with this email. Sign in instead.";
  if (/password should be at least|weak password/i.test(m)) return "The password is too short or too simple. Use at least 8 characters with letters and digits.";
  if (/rate limit|too many/i.test(m)) return "Too many attempts. Wait a few minutes and try again.";
  if (/same.*password/i.test(m)) return "The new password must be different from the old one.";
  if (/failed to fetch|network/i.test(m)) return "Couldn't reach the server. Check your connection and try again.";
  return m || "Something went wrong.";
}
