// first-screen.js - what you can see comes first, everything further down after it.
//
// Covers: the browser's own lazy loading also fetches covers up to a few screens further down at the same time,
// and on a phone those slowed the visible ones by half a second (24 Dec 2026). ui.js cover() leaves a
// cover's address in data-src; this moves it to src: first for the covers on screen, then, once those are there, for the
// ones just below as you scroll toward them. The browser's own lazy loading reaches further: on Books it fetched
// all 99 covers (1.9 MB) at once, and on a slow connection the next page waited behind them. layout.js loads this file, so it works on every page.
//
// Slow work: await firstScreen() before anything that takes a while and shows further down. Where part of it
// can be on the first screen of a phone, await drawn(): the text shows first, but the covers aren't waited for.

const PATIENCE = 1500;   // ms after which the rest no longer waits for a slow cover
let loading = 0, rest = new Set(), timer, waiting = [];   // waiting: who asked for firstScreen()

function start(img) {
  if (!img.dataset.src) return;
  img.src = img.dataset.src;
  img.removeAttribute("data-src");
}

function startRest() {
  clearTimeout(timer);
  loading = 0;
  const now = rest;
  rest = new Set();
  now.forEach(img => near.observe(img));
  waiting.splice(0).forEach(resolve => resolve());
}

// the rest: once they're within NEAR of the screen (sideways too: strips of covers scroll)
const NEAR = "700px 400px";
const near = new IntersectionObserver(entries => {
  for (const { target: img, isIntersecting } of entries) if (isIntersecting) { near.unobserve(img); start(img); }
}, { rootMargin: NEAR });

const done = () => { if (loading && !--loading) startRest(); };

const sight = new IntersectionObserver(entries => {
  for (const { target: img, isIntersecting } of entries) {
    sight.unobserve(img);
    if (!isIntersecting) { rest.add(img); continue; }
    loading++;
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
    start(img);
  }
  clearTimeout(timer);
  if (loading) timer = setTimeout(startRest, PATIENCE); else startRest();
});

const WAITING = "img[data-src]";
const find = node => {
  if (node.nodeType !== 1) return;
  if (node.matches(WAITING)) sight.observe(node);
  node.querySelectorAll(WAITING).forEach(img => sight.observe(img));
};
new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(find)))
  .observe(document.documentElement, { childList: true, subtree: true });
find(document.documentElement);

// Resolves once what's on the page so far has been drawn
export const drawn = () => new Promise(resolve => document.hidden ? resolve() : requestAnimationFrame(() => setTimeout(resolve)));

// Resolves once it has been drawn and its visible covers are there and drawn too
// (or are taking too long). A page in a background tab isn't drawn, so there it doesn't wait.
export async function firstScreen() {
  if (document.hidden) return;
  await drawn();
  await drawn();   // the covers in sight are known only after the first
  if (loading) await new Promise(resolve => waiting.push(resolve));
  await drawn();
}

// Fills a long list in two steps: what fits on a screen, then the rest. A newer call for the same box
// replaces an unfinished one.
const filling = new WeakMap();
export function fillInSteps(box, items, first = 30) {
  const turn = {};
  filling.set(box, turn);
  box.innerHTML = items.slice(0, first).join("");
  if (items.length > first) firstScreen().then(() => {
    if (filling.get(box) === turn) box.insertAdjacentHTML("beforeend", items.slice(first).join(""));
  });
}
