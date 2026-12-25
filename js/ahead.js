// ahead.js - gets the next page ready before the click (25 Dec 2026).
// Every page of incunable reads the whole catalogue, so opening one takes a moment, longer on older computers.
// Chrome and Edge can open a page out of sight and only show it on the click ("prerender"): they start when the
// mouse rests on a link, or on a phone when a link is pressed. Other browsers fetch the page's HTML early.
// Browsers skip this by themselves when the reader saves data or the computer is short of memory.
//
// A page opened out of sight runs its scripts right away, so whatever depends on the moment it's shown
// (the tour's step) must await shown() first.

const CAN_OPEN = !!HTMLScriptElement.supports?.("speculationrules");
// accounts and moderation always open fresh
// no "./" in front: the pattern would then match nothing
const page = name => [`${name}.html`, `${name}.html\\?*`];
const LINKS = { and: [{ href_matches: page("*") }, { not: { href_matches: [...page("account"), ...page("mod")] } }] };

let on = false, rules = null, next = null;   // next: an address asked for by prepare()

// for every link on the page; layout.js calls it once the page may be shown (not on the closed-beta page)
export function openAhead() {
  if (on) return;
  on = true;
  if (!CAN_OPEN) {
    for (const type of ["mouseover", "touchstart"]) document.addEventListener(type, event => {
      const a = event.target.closest?.("a[href]");
      if (a && a.origin === location.origin && /\.html$/.test(a.pathname) && a.pathname !== location.pathname) fetchAhead(a.href);
    }, { passive: true });
    return;
  }
  write();
  // a page opened out of sight shows how things were at that moment: throw it away when something may have
  // changed (a button or a menu on this page, or something saved to the account: auth.js)
  document.addEventListener("click", event => { if (event.target.closest?.("button") && !event.target.closest(".tour")) startOver(); });
  document.addEventListener("change", startOver);
  document.addEventListener("reader-saved", startOver);
}

// one page the reader is likely to open next, right away (the tour)
export function prepare(address) {
  next = address;
  if (CAN_OPEN) write(); else if (address) fetchAhead(address);
}

// without its rules a page opened ahead is dropped; the pause is needed, or the browser takes the new rules for
// the old ones and keeps it
let pause;
function startOver() {
  rules?.remove();
  clearTimeout(pause);
  pause = setTimeout(write, 300);
}

function write() {
  clearTimeout(pause);
  rules?.remove();
  const prerender = [];
  if (on) prerender.push({ where: LINKS, eagerness: "moderate" });
  if (next) prerender.push({ urls: [next], eagerness: "immediate" });
  rules = Object.assign(document.createElement("script"), { type: "speculationrules", textContent: JSON.stringify({ prerender }) });
  document.head.append(rules);
}

const fetched = new Set();
function fetchAhead(address) {
  address = address.split("#")[0];
  if (fetched.has(address)) return;
  fetched.add(address);
  document.head.append(Object.assign(document.createElement("link"), { rel: "prefetch", href: address }));
}

// resolves when the reader sees this page: at once, unless it was opened out of sight
export const shown = () => document.prerendering
  ? new Promise(resolve => document.addEventListener("prerenderingchange", () => resolve(), { once: true })) : Promise.resolve();
