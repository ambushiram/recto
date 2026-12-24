// gate.js - the closed beta (18 Dec 2026; supabase/update-closed-beta.sql, tests t43).
// While the database's switch (closed_beta()) is on, only testers see the site: everyone else gets a
// short "closed beta" page with Sign in / Create an account. The real lock is in the database (it
// answers only testers); this page is what people see. Sign-in, the legal notice and the privacy
// policy stay open to everyone.
// Testers get a welcome note once per browser ("Closed beta" in the footer opens it again).
// style.css keeps each page's content invisible until this says it may be shown (html.gate-open).

import { DISCORD_INVITE } from "./config.js";
import { esc } from "./ui.js";
import { mayBeSignedIn, closedBetaNow } from "./session.js";

const OPEN_PAGES = new Set(["account", "impressum", "privacy"]);
const PASSED = "recto-beta";            // this browser's tester passed the last check: show pages at once
const WELCOMED = "recto-beta-welcome";  // the welcome note has been seen in this browser
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

// what the visitor may see: "open" (no closed beta, or a page open to all), "tester", "signedout",
// "noaccess" (signed in, access taken away) or "unreachable" (the account service can't be reached)
async function state() {
  try {
    // both questions at once; the second only when a sign-in is kept in this browser, so other visitors
    // don't wait for the Supabase library
    const profile = mayBeSignedIn() ? import("./auth.js").then(A => A.myProfile()) : Promise.resolve(null);
    profile.catch(() => {});   // looked at below, or not needed at all once the beta is over
    if (!await closedBetaNow()) return "open";
    const me = await profile;
    if (!me) return "signedout";
    return me.beta === false ? "noaccess" : "tester";
  } catch { return "unreachable"; }
}

// called by layout.js on every page, after the header and footer are in place.
// Resolves with the state once known; "tester" and "open" mean the page is shown.
export async function startGate(page) {
  const html = document.documentElement;
  // previewing on your own computer (python -m http.server) needs no account; the checks in
  // tests/checks.js switch the gate on with sessionStorage "recto-gate-test"
  let testing = false;
  try { testing = !!sessionStorage.getItem("recto-gate-test"); } catch {}
  if (OPEN_PAGES.has(page) || (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !testing)) {
    html.classList.add("gate-open");
    return "open";
  }
  const passed = store.get(PASSED);
  if (passed) html.classList.add("gate-open");   // a known tester: no wait; checked again below
  const now = await state();
  if (now === "tester" || now === "open" || (now === "unreachable" && passed)) {
    store.set(PASSED, now === "open" ? null : "1");
    html.classList.add("gate-open");
    return now === "unreachable" ? "tester" : now;
  }
  store.set(PASSED, null);
  showGate(now);
  return now;
}

function showGate(now) {
  const html = document.documentElement;
  html.classList.remove("gate-open");
  html.classList.add("gate-closed");
  document.title = "Closed beta · incunable";
  const text = {
    signedout: `<p>incunable is in a closed beta: for now, only invited readers can use it.</p>
      <p>If you have an invite code, create an account with it. If you already have an account, sign in.</p>
      <p class="gate-actions"><a class="button" href="account.html">Sign in</a> <a class="button plain" href="account.html?mode=signup">Create an account</a></p>`,
    noaccess: `<p>incunable is in a closed beta, and this account doesn't have access to it at the moment.</p>
      <p class="gate-actions"><button class="button plain" type="button" id="gate-signout">Sign out</button></p>`,
    unreachable: `<p>incunable is in a closed beta. The account service can't be reached right now, so it can't check whether you're signed in. Try again in a moment.</p>`,
  }[now];
  document.querySelector(".gate-panel")?.remove();
  document.querySelector(".site-foot").insertAdjacentHTML("beforebegin",
    `<div class="page gate-panel"><main id="gate"><h1>Closed beta</h1>${text}</main></div>`);
  document.getElementById("gate-signout")?.addEventListener("click", async () => {
    const { signOut } = await import("./auth.js");
    await signOut();
    location.reload();
  });
}

// ---------------------------------------------------------------- the welcome note

export function welcomeText() {
  const discord = DISCORD_INVITE
    ? `<p>There's a Discord server for testers, where you can report problems, ask questions and talk to me and the other testers: <a href="${esc(DISCORD_INVITE)}" target="_blank" rel="noopener">join the incunable Discord</a>.</p>`
    : "";
  return `<h2 id="beta-title">Welcome to the closed beta</h2>
    <p>incunable isn't open to the public yet. You're one of a small group of readers using it before it opens, to find what's broken, confusing or missing.</p>
    <p>What helps most:</p>
    <ul>
      <li>Use it as you normally would: rate books you've read, write reviews and comments, make lists and pick your favourites. You can bring your ratings from another site in Settings &gt; Your data.</li>
      <li>Try to break it: unusual searches, long reviews, odd filters, your phone and other browsers.</li>
      <li>Tell me about anything that doesn't work or doesn't make sense, however small. Missing books can be sent with Suggest.</li>
    </ul>
    ${discord}
    <p>Things may still change or break. Please keep your invite code to yourself; if someone you know would like to join, ask me.</p>`;
}

// the note as a dialog; resolves when it's closed
export function showWelcome() {
  return new Promise(resolve => {
    document.getElementById("beta-welcome")?.remove();
    document.body.insertAdjacentHTML("beforeend",
      `<dialog class="report-dialog beta-welcome" id="beta-welcome" aria-labelledby="beta-title">${welcomeText()}
        <p class="gate-actions"><button class="button" type="button" id="beta-ok">Got it</button></p></dialog>`);
    const dialog = document.getElementById("beta-welcome");
    dialog.addEventListener("close", () => { store.set(WELCOMED, "1"); dialog.remove(); resolve(); });
    document.getElementById("beta-ok").addEventListener("click", () => dialog.close());
    dialog.showModal();
  });
}

// on every page a tester opens: the note the first time
export async function welcomeOnce() {
  if (!store.get(WELCOMED)) await showWelcome();
}

// signing out forgets that this browser passed
export function forgetPassed() { store.set(PASSED, null); }
