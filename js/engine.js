// engine.js - the recommendation logic. No page code here, only math on the data.
//
// A book is compared to another in two ways:
//   1. metrics: how close their 0-100 scores are (only on metrics both books have)
//   2. genres:  how much their genre tags overlap, including inherited parent genres
// The two similarities are blended into one score between 0 and 1.

export const CORE_METRICS = [
  "momentum", "prose_density", "structural_complexity", "abstraction",
  "interiority", "tone", "emotional_intensity", "humor", "scope",
];
export const CONDITIONAL_METRICS = ["plot_vs_character", "moral_ambiguity", "prescriptiveness", "rigor"];
export const ALL_METRICS = [...CORE_METRICS, ...CONDITIONAL_METRICS];

// Tunable numbers. Change these to change how recommendations behave.
export const SETTINGS = {
  metricWeight: 0.5,      // share of the final score that comes from metrics (the rest is genres)
  primaryWeight: 1.0,     // weight of a primary genre tag
  influenceWeight: 0.4,   // weight of an influence ("a bit of this") tag
  parentDecay: 0.5,       // each level up the genre tree keeps half the weight
  pairWeight: 0.75,       // the two halves of one subject (war fiction / war nonfiction) count for more than other links
  linkWeight: 0.5,        // a linked genre (e.g. existentialism <-> existentialist fiction) gets half weight
  rarityPower: 0.75,      // how much rarer genres count for more: 0 = not at all, 1 = fully (see genreRarity)
  clusterThreshold: 0.38, // liked books more similar than this are treated as one taste
  kinThreshold: 0.27,     // ...and this is enough for groups that share a specific genre (two cyberpunk novels)
  clusterMinGenre: 0.18,  // groups whose genres are less alike than this never merge, however alike their traits
  worldWeight: 0.1,       // how much a realistic book loses as a match for fantasy or SF, and the other way round
  ageWeight: 0.03,        // lost per step between children, middle grade, young adult and adult...
  childAgeWeight: 0.15,   // ...and when the liked books are for children or middle grade
  sameAuthorBonus: 0.04,  // gained by a book with an author of the liked books
  weakestWeight: 0.5,     // Recommend: how much of the gap to the liked book a suggestion fits worst is lost
  coverWithin: 0.12,      // a genre missing from a book's suggestions gets one if it's this close to the last of them
  metricBaseline: 0.6,    // raw metric similarity at or below this counts as "unrelated" (see metricSimilarity)
  singleTasteResults: 5,  // how many recs when all liked books are one taste
  perClusterResults: 2,   // how many recs per taste when there are several
  commonGroundResults: 3, // how many "common ground" recs when tastes differ
  commonSpread: 20,       // liked books "agree" on a metric when all scores are within this range
  minCommonTerms: 2,      // fewer shared things than this = no real common ground
  commonMinFit: 0.9,      // a common-ground pick must match the shared genres and traits at least this well...
  commonMinWeakest: 0.3,  // ...and be at least this similar to every liked book
  agreementMerge: 4,      // picks sharing a specific genre and this many things in total count as one taste
  maxTerms: 5,            // how many shared terms to show per recommendation
  adventurousResults: 2,  // "if you're feeling adventurous" picks from across the fiction/nonfiction line
  adventurousMinScore: 0.3, // ...and how good a match they must be without any genre link
  genreTypicalKeep: 0.4,  // For you and a reader's taste line: how much of a trait level their genres explain still counts (see genreBaselines)
  baselineShrink: 5,      // a genre's trait averages are pulled toward its parent genre's as if it had this many more books like that
};

// How a metric is named when a book (or a group of books) sits clearly high or low on it.
// Plain words at both ends, so neither end reads like a grade (decided 16 Dec 2026).
export const METRIC_TERMS = {
  momentum:              { high: "Fast-paced",        low: "Slow-paced" },
  prose_density:         { high: "Dense prose",       low: "Plain prose" },
  structural_complexity: { high: "Complex structure", low: "Straightforward structure" },
  abstraction:           { high: "Abstract",          low: "Concrete" },
  interiority:           { high: "Inward-looking",    low: "Outward-looking" },
  tone:                  { high: "Bleak tone",        low: "Hopeful tone" },
  emotional_intensity:   { high: "Intense",           low: "Restrained" },
  humor:                 { high: "Funny",             low: "Serious" },
  scope:                 { high: "Wide scope",        low: "Intimate scope" },
  plot_vs_character:     { high: "Plot-driven",       low: "Character-driven" },
  moral_ambiguity:       { high: "Morally grey",      low: "Morally clear-cut" },
  prescriptiveness:      { high: "Argues a position", low: "Open-ended" },
  rigor:                 { high: "Rigorous",          low: "Speculative" },
};


// ---------- the genre tree ----------

// A sub-genre can sit under two genres (romantic comedy under Romance and Comedy: genres.json parent2);
// its first parent is its main place, used where one path is needed (breadcrumbs, fiction or nonfiction).
export const parentsOf = node => node ? [node.parent, node.parent2].filter(Boolean) : [];

// a genre and everything above it: Map of genre id -> steps up (itself 0), by the shortest way
const LINEAGES = new WeakMap();   // kept per tree: filters ask for the same few hundred over and over
export function lineage(genreById, id) {
  if (!LINEAGES.has(genreById)) LINEAGES.set(genreById, Object.create(null));
  const known = LINEAGES.get(genreById);
  if (known[id]) return known[id];
  const steps = known[id] = new Map();
  if (genreById[id]) steps.set(id, 0);
  for (const [g, up] of steps) for (const p of parentsOf(genreById[g])) if (!steps.has(p)) steps.set(p, up + 1);
  return steps;
}

// ---------- setup: turn the raw data into something fast to compare ----------

export function prepare(books, genres, series) {
  const genreById = Object.create(null);   // no prototype: genre ids also come from addresses, and "constructor" isn't a genre
  for (const n of genres.nodes) genreById[n.id] = n;
  const depthOf = id => (genreById[id].parent ? depthOf(genreById[id].parent) + 1 : 0);

  // genre links connect fiction and nonfiction branches, e.g. absurdism <-> absurdist fiction; pairs are
  // the stronger ones, between two halves of one subject (war fiction <-> war nonfiction)
  const linked = {}, linkShare = {};
  for (const [list, share] of [[genres.pairs, SETTINGS.pairWeight], [genres.links, SETTINGS.linkWeight]]) {
    for (const [a, b] of list || []) {
      (linked[a] ||= []).push(b);
      (linked[b] ||= []).push(a);
      linkShare[a + "|" + b] = linkShare[b + "|" + a] = share;
    }
  }
  // fiction or nonfiction comes from a book's forms (a memoir is nonfiction whatever its genres;
  // comics, manga and the like alone count as fiction). validate.py book_side works the same way.
  const nonfictionForms = new Set(genres.nonfiction_forms || []);
  const chains = { linked: genreChains(genreById, linked, linkShare), own: genreChains(genreById, {}) };
  // What only some pages need is worked out per book the first time it's asked for: doing it for every
  // book up front took a third of a second on a phone at 6,458 books.
  const lazy = {
    // { genre id: weight }, with parents inheriting a shrinking share
    tagVector: ({ tagList: { ids, weights } }) => Object.fromEntries(ids.map((g, i) => [GENRE_IDS[g], weights[i]])),
    ownTags: book => new Set(tagNumbers(book, chains.own).ids.map(g => GENRE_IDS[g])),   // without links, for wording
    // names of the book's genres and their parents (not influences): shared terms outside this set are
    // shown as influences under covers and in rows (ui.js termHtml)
    genreNames: book => {
      const names = new Set();
      for (const id of book.primary) for (const g of lineage(genreById, id).keys()) names.add(genreById[g].name);
      return names;
    },
    ownGenreTerms: book => [...book.primary, ...book.influence].filter(id => genreById[id]).map(id => genreById[id].name),   // genres, then influences
    // plain number lists for quick comparing (see similarity)
    tagList: book => tagNumbers(book, chains.linked),
    metricList: book => scoreNumbers(book.metrics),
  };
  // data.js makes books that share a prototype, so these go there once; plain objects (tests) get one too
  const made = books.length ? Object.getPrototypeOf(books[0]) : Object.prototype;
  const plain = made === Object.prototype, shared = plain ? {} : made;
  if ("metricList" in shared) delete lazy.metricList;   // data.js has its own
  keepOnFirstUse(shared, lazy);
  const sides = new Map();   // books with the same forms share one list of them
  for (const book of books) {
    if (plain) {
      for (const name in lazy) delete book[name];   // left from an earlier prepare() of the same books
      Object.setPrototypeOf(book, shared);
    }
    book.forms ||= book.form ? [book.form] : [];   // older data had one form as a string
    book.audience ||= "adult";
    if (!sides.has(book.forms)) sides.set(book.forms, book.forms.some(f => nonfictionForms.has(f)) ? "nonfiction" : "fiction");
    book.side = sides.get(book.forms);
  }

  // the volume we ever recommend from each series: book 1, or the first scored volume when book 1
  // isn't in the catalogue (prequels numbered 0, like The Assassin's Blade, aren't where readers start)
  const entryPoint = {};
  for (const s of series) entryPoint[s.id] = (s.volumes.find(v => v.position >= 1) || s.volumes[0]).book_id;

  countLater(books, chains.linked);
  let means = null, spread = null;
  const bookById = {};
  for (const b of books) bookById[b.id] = b;

  return {
    books,
    bookById,
    genreById,
    chains,
    depthOf,
    series,
    seriesById: Object.fromEntries(series.map(s => [s.id, s])),
    linked,
    entryPoint,
    // catalogue average per metric, so summaries can name what is unusual about a taste
    get metricMeans() { return means ||= averages(books); },
    // how far books usually are from that average (standard deviation)
    get metricSpread() { return spread ||= spreads(books, this.metricMeans); },
  };
}

// How many books have each score, per metric in the order of ALL_METRICS: [[score, books], ...]. data.js counts them
// while they're still packed, which is far quicker than opening every book; plain lists of books (tests) are counted here.
export const scoreCounts = books => books.scoreCounts ||= ALL_METRICS.map((_, k) => {
  const found = new Map();
  for (const b of books) { const v = b.metricList[k]; if (v === v) found.set(v, (found.get(v) || 0) + 1); }   // NaN: no score
  return [...found];
});

function averages(books) {
  const counts = scoreCounts(books), out = {};
  ALL_METRICS.forEach((key, k) => {
    let sum = 0, count = 0;
    for (const [v, n] of counts[k]) { sum += v * n; count += n; }
    out[key] = sum / count;
  });
  return out;
}

function spreads(books, means) {
  const counts = scoreCounts(books), out = {};
  ALL_METRICS.forEach((key, k) => {
    let sum = 0, count = 0;
    for (const [v, n] of counts[k]) { sum += n * (v - means[key]) ** 2; count += n; }
    out[key] = Math.sqrt(sum / count) || 1;
  });
  return out;
}

// Adds properties that are worked out the first time they're read, then kept: { name: object => value }
export function keepOnFirstUse(prototype, makers) {
  for (const [name, make] of Object.entries(makers)) {
    const kept = Symbol(name);
    Object.defineProperty(prototype, name, { configurable: true, get() { return this[kept] ??= make(this); } });
  }
}

// What a book's genres alone would lead you to expect, so traits that come with a genre don't
// read as a reader's taste. Someone who rates a lot of grimdark isn't necessarily a fan of bleak
// books: bleakness is what grimdark is. Each genre's average of every trait counts all books in it
// and its sub-genres (weighted like the tag vectors: genre 1, influence 0.4, parents half), and is
// pulled toward its parent genre's average (a top-level genre toward the catalogue's) as if it had
// baselineShrink more books there, so a genre of 5 books isn't taken at its word. The book itself is
// left out, so a small genre doesn't simply echo it. A book's expected trait is the mix of its own
// genres and influences (1 and 0.4). book.tasteMetrics keeps genreTypicalKeep of the genre-typical
// part and all of the rest:
//   taste = value - (1 - keep) * (expected - catalogue average)
// For you and readerTaste compare books on these; everything else uses the real scores.
// Worked out on first use (tens of milliseconds), so pages that never need it don't wait for it, and only
// for the books asked for: a profile needs just the ones its reader rated.
export function prepareTaste(db, books = db.books) {
  db.addTaste ||= genreBaselines(db);
  for (const book of books) if (!book.tasteList) db.addTaste(book);
}

// Works out the genres' averages; the answer is a function that gives one book its tasteMetrics
function genreBaselines({ books, genreById, chains, metricMeans }) {
  // number lists instead of objects: with 6,000+ books and 13 traits this is the slowest thing the engine does
  // (genre number * 13 + trait number = where that genre's average of that trait sits)
  const M = ALL_METRICS.length;
  const own = new Map(books.map(b => [b, tagNumbers(b, chains.own)]));
  const sum = new Float64Array(M * GENRE_NUMBER.size), weight = new Float64Array(sum.length);
  for (const [book, { ids, weights }] of own) {
    const values = book.metricList;
    for (let t = 0; t < ids.length; t++) {
      const w = weights[t];
      for (let k = 0, i = ids[t] * M; k < M; k++, i++) {
        if (values[k] !== values[k]) continue;   // NaN: no score
        sum[i] += w * values[k]; weight[i] += w;
      }
    }
  }
  const shrink = SETTINGS.baselineShrink, keep = SETTINGS.genreTypicalKeep;
  const means = ALL_METRICS.map(key => metricMeans[key]);
  const paths = {};   // each genre (as numbers) from its top-level genre down to itself
  const pathTo = id => paths[id] ||= [...(genreById[id].parent ? pathTo(genreById[id].parent) : []), genreNumber(id)];
  const mine = new Float64Array(GENRE_NUMBER.size);   // this book's own weight in each genre, so it can be left out
  return book => {
    const values = book.metricList, { ids, weights } = own.get(book);
    ids.forEach((g, t) => { mine[g] = weights[t]; });
    const direct = [...book.primary.map(id => [id, SETTINGS.primaryWeight]),
                    ...book.influence.map(id => [id, SETTINGS.influenceWeight])].filter(([id]) => genreById[id]).map(([id, w]) => [pathTo(id), w]);
    book.expectedMetrics = {};
    book.tasteMetrics = {};
    ALL_METRICS.forEach((key, k) => {
      const v = values[k];
      if (v !== v) { book.tasteMetrics[key] = null; return; }
      let total = 0, share = 0;
      for (const [path, w] of direct) {
        // from the top down, each genre's average without this book, pulled toward its parent's
        let average = means[k];
        for (const g of path) {
          const i = g * M + k, m = mine[g];
          average = (sum[i] - m * v + shrink * average) / (weight[i] - m + shrink);
        }
        total += w * average; share += w;
      }
      const expected = share ? total / share : means[k];
      book.expectedMetrics[key] = expected;
      book.tasteMetrics[key] = v - (1 - keep) * (expected - means[k]);
    });
    book.tasteList = scoreNumbers(book.tasteMetrics);
    ids.forEach(g => { mine[g] = 0; });
  };
}

// What one tag adds to a book's tag vector, worked out once per genre: itself at 1, each parent at half
// the level below, and first the genres linked to it (at linkWeight or pairWeight). { genre id: [[id, weight, genre number], ...] }
function genreChains(genreById, linked, linkShare) {
  const chains = {};
  for (const id of Object.keys(genreById)) {
    const steps = chains[id] = [];
    const add = (start, weight) => {
      for (const [g, up] of lineage(genreById, start)) steps.push([g, weight * SETTINGS.parentDecay ** up, genreNumber(g)]);
    };
    for (const other of linked[id] || []) add(other, linkShare[id + "|" + other]);
    add(id, 1);
  }
  return chains;
}


// ---------- similarity ----------

// Every page with recommendations compares one book (or an average of several) with the whole catalogue,
// so both halves work on plain number lists kept on the book, made the first time they're needed.
// In similarity(a, b), a is the one that stays the same through such a loop.

// 13 scores in ALL_METRICS order, NaN where there is none
const scoreNumbers = scores => Float64Array.from(ALL_METRICS, key => scores[key] ?? NaN);
const metricList = (x, field) => field === "metrics" ? (x.metricList ||= scoreNumbers(x.metrics)) : (x.tasteList ||= scoreNumbers(x[field]));

// A tag vector as numbers: which genres (each has a number), their weights, and the vector's squared length (rareLength)
const GENRE_NUMBER = new Map(), GENRE_IDS = [];   // id -> number, number -> id
function genreNumber(id) {
  if (!GENRE_NUMBER.has(id)) GENRE_NUMBER.set(id, GENRE_IDS.push(id) - 1);
  return GENRE_NUMBER.get(id);
}
const tagNumberList = (ids, weights) => ({ ids, weights, norm: 0, byGenre: null });
// an average of several books (centroid) has only its tag vector; books get theirs straight from their tags
const tagList = x => x.tagList ||= tagNumberList(Object.keys(x.tagVector).map(genreNumber), Object.values(x.tagVector));

// a book's genres and influences with everything above and linked to them; of several weights for one genre the highest counts
function tagNumbers(book, chains) {
  const ids = [], weights = [];
  const add = (id, weight) => {
    for (const [g, share, number] of chains[id] || [[id, 1, genreNumber(id)]]) {
      const w = weight * share, i = ids.indexOf(number);
      if (i < 0) { ids.push(number); weights.push(w); } else if (w > weights[i]) weights[i] = w;
    }
  };
  for (const id of book.primary) add(id, SETTINGS.primaryWeight);
  for (const id of book.influence) add(id, SETTINGS.influenceWeight);
  return tagNumberList(ids, weights);
}

// 1 = identical scores, 0 = unrelated. Skips metrics either book lacks.
// Raw closeness is rescaled: any two random books are already ~0.74 close, because most
// scores sit in the middle of the scale. Everything at or below the baseline counts as 0,
// so metrics actually separate books instead of making everything look similar.
// field "tasteMetrics" compares the scores with genre-typical levels partly taken out (For you).
export function metricSimilarity(a, b, field = "metrics") {
  let total = 0, count = 0;
  const xs = metricList(a, field), ys = metricList(b, field);
  for (let i = 0; i < xs.length; i++) {
    const gap = Math.abs(xs[i] - ys[i]);
    if (gap !== gap) continue;   // NaN: one of them has no score here
    total += gap;
    count++;
  }
  if (!count) return 0;
  const raw = 1 - total / count / 100;
  return Math.max(0, (raw - SETTINGS.metricBaseline) / (1 - SETTINGS.metricBaseline));
}

// Rarer genres count for more: sharing "Cosy mystery" says more about two books than sharing "Comedy fiction".
// A genre's rarity is log(all books / books tagged with it or with something under or linked to it), toned down
// by rarityPower so that the rarer of a book's two genres doesn't take over its suggestions. Worked out from
// the catalogue on first use, so it keeps up as books are added. Tags are counted, not books: a book with two kinds of fantasy counts twice
// for Fantasy, which hardly matters here and takes a fraction of the time.
let rarity = null, counting = null;
function countLater(books, chains) { rarity = null; counting = { books, chains }; }
function genreRarity() {
  const { books, chains } = counting, count = new Float64Array(GENRE_NUMBER.size);
  const tags = books.tagCounts || {};   // data.js counts them quickly; plain lists of books (tests) are counted here
  if (!books.tagCounts) for (const b of books) for (const id of [...b.primary, ...b.influence]) tags[id] = (tags[id] || 0) + 1;
  for (const id in tags) for (const g of new Set((chains[id] || []).map(step => step[2]))) count[g] += tags[id];
  return rarity = count.map(n => Math.max(0.1, Math.log(books.length / (n || 1))) ** SETTINGS.rarityPower);
}

// cosine similarity of two tag vectors, with rarer genres counting for more: 1 = same genres, 0 = nothing in common
export function tagSimilarity(a, b) {
  const x = tagList(a), y = tagList(b), rare = rarity || genreRarity();
  if (!x.byGenre) {
    x.byGenre = new Float64Array(rare.length);
    x.ids.forEach((id, i) => { x.byGenre[id] = x.weights[i] * rare[id]; });
  }
  const { ids, weights } = y;
  let dot = 0;
  for (let i = 0; i < ids.length; i++) dot += x.byGenre[ids[i]] * weights[i];
  return dot && dot / Math.sqrt(rareLength(x, rare) * rareLength(y, rare));
}

// a tag vector's squared length, measured the same way
function rareLength(x, rare) {
  if (x.norm) return x.norm;
  let sum = 0;
  for (let i = 0; i < x.ids.length; i++) sum += x.weights[i] * x.weights[i] * rare[x.ids[i]];
  return x.norm = sum;
}

export function similarity(a, b, field = "metrics") {
  const m = SETTINGS.metricWeight;
  return m * metricSimilarity(a, b, field) + (1 - m) * tagSimilarity(a, b);
}

// ---------- clustering the books a user liked ----------

// Two groups share a specific genre when a book in each has it as a genre, not as an influence
// ("Fantasy" alone doesn't count).
function sameGenre(db, g1, g2) {
  return g1.some(a => a.primary.some(id => !db.genreById[id]?.broad && g2.some(b => b.primary.includes(id))));
}

// Average-linkage clustering: keep merging the two most similar groups
// until no pair of groups is more similar than the threshold.
// Two groups also count as one taste when, together, they clearly agree on concrete
// things: at least one specific shared genre plus enough shared traits. This keeps the
// grouping consistent with "common ground" (e.g. Animal Farm + 1984).
function stronglyAgree(db, books) {
  const { genres, metrics } = agreement(db, books);
  return genres.length >= 1 && genres.length + metrics.length >= SETTINGS.agreementMerge;
}

export function clusterBooks(books, db = null) {
  let clusters = books.map(b => [b]);
  const groupSimilarity = (g1, g2) => {
    let sum = 0;
    for (const a of g1) for (const b of g2) sum += similarity(a, b);
    return sum / (g1.length * g2.length);
  };
  // alike in traits only, two books can't share suggestions: every one would leave one of them out
  const genresAlike = (g1, g2) => {
    let sum = 0;
    for (const a of g1) for (const b of g2) sum += tagSimilarity(a, b);
    return sum / (g1.length * g2.length) >= SETTINGS.clusterMinGenre;
  };
  while (clusters.length > 1) {
    let best = null;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const s = groupSimilarity(clusters[i], clusters[j]);
        const close = genresAlike(clusters[i], clusters[j]) && (s >= SETTINGS.clusterThreshold ||
          (db && s >= SETTINGS.kinThreshold && sameGenre(db, clusters[i], clusters[j])) ||
          (db && stronglyAgree(db, [...clusters[i], ...clusters[j]])));
        if (close && (!best || s > best.s)) best = { i, j, s };
      }
    }
    if (!best) break;   // no pair is close enough: the remaining groups are separate tastes
    clusters[best.i] = clusters[best.i].concat(clusters[best.j]);
    clusters.splice(best.j, 1);
  }
  return clusters;
}

// an "average book" of a cluster: mean metrics (real and taste) and mean tag weights
function centroid(group) {
  const mean = field => {
    const out = {};
    for (const key of ALL_METRICS) {
      const values = group.map(b => b[field]?.[key]).filter(v => v != null);
      out[key] = values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
    }
    return out;
  };
  const tagVector = {};
  for (const b of group) {
    const { ids, weights } = b.tagList;
    ids.forEach((g, i) => { tagVector[GENRE_IDS[g]] = (tagVector[GENRE_IDS[g]] || 0) + weights[i] / group.length; });
  }
  return { metrics: mean("metrics"), tasteMetrics: mean("tasteMetrics"), tagVector,
    age: group.reduce((sum, b) => sum + ageOf(b), 0) / group.length };
}


// ---------- recommending ----------

// Books that may be recommended: not already liked, not a later volume of any series,
// and not from a series the user already picked a volume of.
function candidates(db, excluded) {
  const excludedSeries = new Set(excluded.map(b => b.series_id).filter(id => id != null));
  const excludedIds = new Set(excluded.map(b => b.id));
  return db.books.filter(b =>
    !excludedIds.has(b.id) &&
    (b.series_id == null || (db.entryPoint[b.series_id] === b.id && !excludedSeries.has(b.series_id)))
  );
}

// Fiction for fiction and nonfiction for nonfiction: linked genres would otherwise put a childhood
// memoir among the suggestions for a coming-of-age novel. Liked books from both sides allow both.
// The other side has its own place, the adventurous picks.
function sameSide(liked, pool) {
  return liked.every(b => b.side === liked[0].side) ? pool.filter(b => b.side === liked[0].side) : pool;
}

// How far a book is from the everyday world: 1 = fantasy or science fiction (or a genre right under
// them), less when that's only an influence, 0 = none of it. Without this a political fantasy novel got only
// realistic political novels, because they match its other genres. Horror is left out: much of it is set in
// our world, and Macbeth got Carrie and Pet Sematary instead of Richard III.
const OTHER_WORLDS = ["fantasy", "science_fiction"];
let otherWorlds = null;   // their genre numbers
function unreal(x) {
  if (x.unreal != null) return x.unreal;
  otherWorlds ||= OTHER_WORLDS.map(genreNumber);
  const { ids, weights } = tagList(x);
  let most = 0;
  for (let i = 0; i < ids.length; i++) if (weights[i] > most && otherWorlds.includes(ids[i])) most = weights[i];
  return x.unreal = Math.min(1, most / SETTINGS.parentDecay);
}
const worldGap = (a, b) => SETTINGS.worldWeight * Math.abs(unreal(a) - unreal(b));

// Who a book is for, as a number; an average of several books carries its own (centroid)
const AGES = { children: 0, middle_grade: 1, young_adult: 2, adult: 3 };
const ageOf = x => x.age ?? AGES[x.audience] ?? AGES.adult;
// (a is the liked book or group)
const misfit = (a, b) => worldGap(a, b)
  + (ageOf(a) < 1.5 ? SETTINGS.childAgeWeight : SETTINGS.ageWeight) * Math.abs(ageOf(a) - ageOf(b));

// Books with explicit sex are never suggested for children's and young adult books, unless one of
// the liked books has it too. In a mixed group, half or more of them for younger readers is enough.
function ageFit(liked, pool) {
  const young = liked.filter(b => ageOf(b) < AGES.adult).length;
  return young * 2 >= liked.length && !liked.some(b => b.explicit) ? pool.filter(b => !b.explicit) : pool;
}

// The first n of a ranked list with no more than 2 books by one author (1 in a list of 2)
function varied(db, ranked, n) {
  const most = n <= 2 ? 1 : 2, count = {}, out = [];
  for (const pick of ranked) {
    if (out.length === n) break;
    const keys = (pick.book.people || []).map(p => p.key).filter(key => !db.people?.pages[key]?.gathers);
    if (keys.some(key => count[key] >= most)) continue;
    for (const key of keys) count[key] = (count[key] || 0) + 1;
    out.push(pick);
  }
  return out;
}

// The authors of some books, as keys; pages that gather books without a named author don't count
const authorKeys = (db, books) => new Set(books.flatMap(b => (b.people || []).map(p => p.key))
  .filter(key => !db.people?.pages[key]?.gathers));

// The n best of a pool: likeness(book) minus cost(book), never more than maxGain above likeness. The costs take a while for
// thousands of books, so they're worked out from the most alike down, until no book left could still get in.
function best(db, pool, n, likeness, cost, maxGain = 0) {
  const alike = pool.map(b => ({ book: b, score: likeness(b) })).sort((x, y) => y.score - x.score);
  for (let some = 60; ; some *= 4) {
    const top = varied(db, alike.slice(0, some).map(p => ({ book: p.book, score: p.score - cost(p.book) }))
      .sort((x, y) => y.score - x.score), n);
    if (some >= alike.length || (top.length === n && top[n - 1].score > alike[some].score + maxGain)) return top;
  }
}

// The n books most like a target: a book, or the average of the liked ones.
// weakest: a book that suits one of the liked books much less than the average loses points for it.
function topMatches(db, target, liked, pool, n, { skipIds = new Set(), weakest = false } = {}) {
  const authors = authorKeys(db, liked), bonus = SETTINGS.sameAuthorBonus;
  const cost = b => {
    let lost = misfit(target, b);
    if ((b.people || []).some(p => authors.has(p.key))) lost -= bonus;
    if (weakest && liked.length > 1) {
      const least = Math.min(...liked.map(l => similarity(l, b)));
      lost += SETTINGS.weakestWeight * Math.max(0, similarity(target, b) - least);
    }
    return lost;
  };
  const from = pool.filter(b => !skipIds.has(b.id)), likeness = b => similarity(target, b);
  const top = best(db, from, n, likeness, cost, bonus);
  return liked.length === 1 && n > 2 ? covered(db, liked[0], from, top, b => likeness(b) - cost(b)) : top;
}

// Every genre of a book in at least one of its suggestions, when there's a good enough one: otherwise one genre
// can take them all (House of Leaves got only metafiction, no horror). It takes the place of the lowest
// suggestion the other genres can do without, never the first.
function covered(db, book, pool, top, score) {
  const has = (b, genre) => b.primary.some(id => lineage(db.genreById, id).has(genre));
  const out = [...top];
  for (const genre of book.primary) {
    if (out.some(p => has(p.book, genre))) continue;
    const authors = authorKeys(db, out.map(p => p.book));
    let found = null;
    for (const b of pool) {
      if (!has(b, genre) || (b.people || []).some(p => authors.has(p.key))) continue;
      const s = score(b);
      if (!found || s > found.score) found = { book: b, score: s };
    }
    if (!found || found.score < top.at(-1).score - SETTINGS.coverWithin) continue;
    const spare = out.findLastIndex((p, i) => i > 0 &&
      book.primary.every(g => !has(p.book, g) || out.some(q => q !== p && has(q.book, g))));
    if (spare > 0) out.splice(spare, 1, found);
  }
  return out.sort((a, b) => b.score - a.score);
}

// Main entry point for the recommendation page. Returns:
// {
//   oneTaste: true/false,                 false = the picks fall into several groups
//   groups: [ { liked: [books], label, recommendations: [ { book, score, terms } ] } ],
//   commonGround: null or { terms, recommendations }   only when there are several groups
// }
export function recommend(db, likedBooks) {
  const clusters = clusterBooks(likedBooks, db);
  const pool = candidates(db, likedBooks);
  const oneTaste = clusters.length === 1;
  const perCluster = oneTaste ? SETTINGS.singleTasteResults : SETTINGS.perClusterResults;
  const used = new Set();

  const groups = clusters.map(group => {
    const center = centroid(group);
    const picks = topMatches(db, center, group, ageFit(group, sameSide(group, pool)), perCluster, { skipIds: used, weakest: true });
    picks.forEach(p => used.add(p.book.id));
    return {
      liked: group,
      label: clusterLabel(db, center, group),
      shared: group.length > 1 ? agreement(db, group).terms : [],
      recommendations: picks.map(p => ({ book: p.book, score: p.score, terms: groupTerms(db, group, p.book) })),
    };
  });

  const common = oneTaste ? null : commonGround(db, likedBooks, ageFit(likedBooks, sameSide(likedBooks, pool)), used);
  common?.recommendations.forEach(r => used.add(r.book.id));
  return {
    oneTaste,
    groups,
    commonGround: common,
    adventurous: oneTaste ? adventurous(db, likedBooks, ageFit(likedBooks, pool), used) : [],   // only for a single taste
    summary: oneTaste ? tasteSummary(db, likedBooks) : null,
  };
}

// ---------- "For you": recommendations from a reader's ratings ----------

// ratings: [{ book, stars }] with stars 1-10. Books rated above the reader's own average are
// their taste; books rated well below it push similar books down. The liked books are split into
// tastes like on the Recommend page, so a reader of Kafka and of fantasy gets both, not a blend.
// Books are matched on tasteMetrics: a trait level the reader's genres already explain (bleakness
// for grimdark) counts for less, so it doesn't pull in bleak books from every other genre.
// Returns null below FOR_YOU_MIN ratings, else { groups: [ { because: [books], recommendations } ] }.
export const FOR_YOU_MIN = 5;

// `read`: books read but not rated; they are left out, and say nothing about taste
export function forYou(db, ratings, total = 12, read = []) {
  const rated = ratings.filter(r => r.book);
  if (rated.length < FOR_YOU_MIN) return null;
  prepareTaste(db);
  const mean = rated.reduce((s, r) => s + r.stars, 0) / rated.length;
  const byStars = [...rated].sort((a, b) => b.stars - a.stars);   // stable: equal stars keep the given order

  let liked = byStars.filter(r => r.stars - mean >= 0.5 && r.stars >= 6);
  if (!liked.length) liked = byStars.filter(r => r.stars >= 6);       // everything rated the same
  if (!liked.length) liked = byStars.slice(0, 3);                       // nothing rated well at all
  liked = liked.slice(0, 20);
  const disliked = byStars.filter(r => r.stars - mean <= -1.5 || r.stars <= 4).slice(-8).map(r => r.book);

  const starsOf = new Map(rated.map(r => [r.book.id, r.stars]));
  const clusters = clusterBooks(liked.map(r => r.book), db)
    .map(group => ({ group, weight: group.reduce((s, b) => s + (starsOf.get(b.id) - mean + 1), 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
  const totalWeight = clusters.reduce((s, c) => s + c.weight, 0);
  const pool = candidates(db, [...rated.map(r => r.book), ...read]);
  const used = new Set();

  const penalty = book => disliked.length ? 0.4 * Math.max(...disliked.map(d => similarity(d, book, "tasteMetrics"))) : 0;
  const groups = clusters.map(({ group, weight }) => {
    const n = clusters.length === 1 ? total : Math.max(3, Math.round(total * weight / totalWeight));
    const center = centroid(group);
    const picks = best(db, ageFit(group, pool).filter(b => !used.has(b.id)), n,
      b => similarity(center, b, "tasteMetrics"), b => misfit(center, b) + penalty(b));
    picks.forEach(p => used.add(p.book.id));
    return {
      because: [...group].sort((a, b) => starsOf.get(b.id) - starsOf.get(a.id)).slice(0, 3),
      recommendations: picks.map(p => ({ book: p.book, score: p.score, terms: groupTerms(db, group, p.book) })),
    };
  });
  return { groups };
}

// ---------- series ----------

// A series' profile is the average of its volumes, so it can be compared like a book.
function seriesProfile(db, series) {
  const volumes = series.volumes.map(v => db.bookById[v.book_id]).filter(Boolean);
  return { ...centroid(volumes), volumes };
}

// Other series most like this one (compared by their average profiles).
export function similarSeries(db, series, n = 5) {
  const me = seriesProfile(db, series);
  const fits = new Set(ageFit(me.volumes, db.books));   // no explicit series for children's and young adult ones
  return db.series
    .filter(s => s.id !== series.id)
    .map(s => ({ series: s, profile: seriesProfile(db, s) }))
    .filter(({ profile }) => profile.volumes.every(b => fits.has(b)))
    .map(({ series: s, profile }) => ({ series: s, score: similarity(me, profile) - misfit(me, profile) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// Authors whose books are most like one author's. Author B's score = the mean, over the author's
// books, of the best similarity to any of B's books. Books from the author's own
// series don't count, so a series' other writers don't come up just for sharing it, and neither do books
// written with the author. Pages that gather books without a named author never come up.
export function similarAuthors(db, key, n = 4) {
  const own = db.authorPages.get(key)?.books || [];
  if (!own.length) return [];
  const ownSeries = new Set(own.map(b => b.series_id).filter(id => id != null));
  const byAuthor = new Map();
  for (const b of db.books) {
    if (ownSeries.has(b.series_id) || b.people.some(p => p.key === key)) continue;
    for (const k of new Set(b.people.map(p => p.key))) {
      if (!db.people.pages[k]?.gathers) (byAuthor.get(k) || byAuthor.set(k, []).get(k)).push(b);
    }
  }
  const scored = [];
  for (const [k, books] of byAuthor) {
    // each pair is compared once and serves both ways: b's best match among own, and own[i]'s among theirs
    const ownBest = own.map(() => 0);
    const best = books.map(b => {
      let s = 0;
      own.forEach((a, i) => { const x = similarity(a, b); if (x > s) s = x; if (x > ownBest[i]) ownBest[i] = x; });
      return { b, s };
    });
    const score = ownBest.reduce((sum, x) => sum + x, 0) / own.length;
    scored.push({ k, books, best, score });
  }
  // co-writers with only the same books here would come up side by side: the first of them is enough
  const top = [];
  for (const one of scored.sort((x, y) => y.score - x.score)) {
    if (top.length === n) break;
    if (!top.some(t => one.books.every(b => t.books.includes(b)))) top.push(one);
  }
  return top.map(({ k, books, best }) => {
    const counts = {};
    for (const b of books) for (const id of b.primary) counts[id] = (counts[id] || 0) + 1;
    return {
      key: k,
      name: db.authorPages.get(k).name,
      books: best.sort((x, y) => y.s - x.s).slice(0, 3).map(x => x.b),
      // a linked pair (existentialist fiction and existentialism) counts once
      genres: Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([id]) => id)
        .reduce((top, id) => top.length < 2 && !top.some(t => (db.linked[t] || []).includes(id)) ? [...top, id] : top, [])
        .map(id => db.genreById[id].name),
    };
  });
}

// Books from outside the series that match its average profile.
export function booksLikeSeries(db, series, n = 8) {
  const me = seriesProfile(db, series);
  const pool = candidates(db, me.volumes);
  return topMatches(db, me, me.volumes, ageFit(me.volumes, pool), n).map(p => ({ book: p.book, score: p.score, terms: sharedTerms(db, me.volumes, p.book) }));
}

// For a book's own page: similar books from outside its series.
export function similarBooks(db, book, n = 6) {
  const pool = candidates(db, [book]);
  return topMatches(db, book, [book], ageFit([book], pool), n).map(p => ({ book: p.book, score: p.score, terms: sharedTerms(db, [book], p.book) }));
}


// ---------- adventurous picks ----------

const isFiction = book => book.side === "fiction";   // from the book's forms (prepare)

// Picks from the other side of the fiction / nonfiction line, ranked by how well they match
// the liked books (genre links let a psychological novel reach psychology, and so on).
// Books with at least some genre overlap come first; otherwise it falls back to metrics alone.
function adventurous(db, liked, pool, used) {
  const fictionShare = liked.filter(isFiction).length / liked.length;
  const wantFiction = fictionShare < 0.5;   // mostly nonfiction picks -> suggest fiction, and vice versa
  const center = centroid(liked);
  const picks = pool
    .filter(b => !used.has(b.id) && isFiction(b) === wantFiction)
    .map(b => ({ book: b, score: similarity(center, b), linked: tagSimilarity(center, b) > 0 }))
    .filter(p => p.linked || p.score >= SETTINGS.adventurousMinScore)   // no random filler
    .sort((x, y) => (y.linked - x.linked) || (y.score - x.score))
    .slice(0, SETTINGS.adventurousResults);
  // terms are taken against the liked book it matches best, since it rarely matches all of them
  return picks.map(p => {
    const closest = liked.reduce((best, b) => similarity(b, p.book) > similarity(best, p.book) ? b : best);
    return { book: p.book, score: p.score, via: closest, terms: sharedTerms(db, [closest], p.book) };
  });
}


// ---------- taste summary ----------

// "Not preachy" and "not rigorous" aren't traits worth naming: they made memoirs "speculative".
const worthNaming = m => m.avg >= 50 || !["prescriptiveness", "rigor"].includes(m.key);

// Plain words for the one-sentence summary of a taste ("bleak, introspective and morally grey").
const METRIC_WORDS = {
  momentum:              { high: "fast-paced",           low: "slow-burning" },
  prose_density:         { high: "densely written",      low: "plainly written" },
  structural_complexity: { high: "structurally complex", low: "straightforward" },
  abstraction:           { high: "idea-driven",          low: "grounded" },
  interiority:           { high: "introspective",        low: "outward-looking" },
  tone:                  { high: "bleak",                low: "hopeful" },
  emotional_intensity:   { high: "emotionally intense",  low: "emotionally restrained" },
  humor:                 { high: "funny",                low: "serious" },
  scope:                 { high: "epic in scope",        low: "intimate" },
  plot_vs_character:     { high: "plot-driven",          low: "character-driven" },
  moral_ambiguity:       { high: "morally grey",         low: "morally clear-cut" },
  prescriptiveness:      { high: "opinionated",          low: "open-ended" },
  rigor:                 { high: "rigorous",             low: "speculative" },
};

// "A, B and C"
export const inWords = items => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

// "Your picks are all bleak, introspective and morally grey." What they share is in the "In common" line below it.
// For a single book: its three most distinctive traits instead. "Distinctive" means far from
// the catalog average, so a trait almost every book has (like a simple structure) isn't picked.
export function tasteSummary(db, liked) {
  let metrics, subject;
  const unusual = m => Math.abs(m.avg - db.metricMeans[m.key]);
  if (liked.length === 1) {
    const book = liked[0];
    metrics = ALL_METRICS
      .filter(key => book.metrics[key] != null)
      .map(key => ({ key, avg: book.metrics[key] }))
      .filter(m => unusual(m) >= 15 && Math.abs(m.avg - 50) >= 15);
    subject = `${book.title} is`;
  } else {
    ({ metrics } = agreement(db, liked));
    subject = "Your picks are all";
  }
  const words = metrics.filter(worthNaming).sort((a, b) => unusual(b) - unusual(a)).slice(0, 3)
    .map(m => METRIC_WORDS[m.key][m.avg >= 50 ? "high" : "low"]);
  return words.length ? `${subject} ${inWords(words)}.` : null;
}


// A genre or trait in lowercase for use inside a sentence; abbreviations stay in capitals ("hard SF", "AI fiction")
export const lowerTerm = s => String(s).toLowerCase().replace(/\b(sf|ai|lgbtq)\b/g, m => m.toUpperCase());


// ---------- common ground ----------

// What a set of books agrees on: shared genres, and metrics where all scores are close
// and clearly high or low; the most unusual first (measured like bookTraits: nearly every book is
// serious, so "Serious" says less than "Dense prose").
export function agreement(db, books) {
  const metrics = [];
  for (const key of ALL_METRICS) {
    const values = books.map(b => b.metrics[key]);
    if (values.some(v => v == null)) continue;
    if (Math.max(...values) - Math.min(...values) > SETTINGS.commonSpread) continue;
    const avg = values.reduce((s, v) => s + v, 0) / values.length;
    if (avg >= 65 || avg <= 35) metrics.push({ key, avg, strength: Math.abs(avg - db.metricMeans[key]) / db.metricSpread[key] });
  }
  metrics.sort((a, b) => b.strength - a.strength);
  const genres = sharedGenreIds(db, books);
  const terms = [
    ...genres.slice(0, 3).map(id => db.genreById[id].name),
    ...metrics.filter(worthNaming).map(m => METRIC_TERMS[m.key][m.avg >= 50 ? "high" : "low"]),
  ].slice(0, SETTINGS.maxTerms + 1);
  return { terms, genres, metrics };
}

// Books that match what ALL liked books agree on, ranked on those things only.
function commonGround(db, liked, pool, used) {
  const { terms, genres, metrics } = agreement(db, liked);
  if (terms.length < SETTINGS.minCommonTerms) return { terms, recommendations: [] }; // too little in common

  const score = book => {
    let total = 0, parts = 0;
    for (const m of metrics) {
      if (book.metrics[m.key] == null) continue;
      total += 1 - Math.abs(book.metrics[m.key] - m.avg) / 100;
      parts++;
    }
    for (const id of genres) { total += book.tagVector[id] ? 1 : 0; parts++; }
    return parts ? total / parts : 0;
  };
  // Many books match the shared traits almost perfectly, so that score is only a gate.
  // Among the books that pass it, the best are those closest to the liked book they are
  // least like: good company for every pick, not great for one and a stranger to another.
  const weakest = book => Math.min(...liked.map(l => similarity(l, book)));
  const picks = pool
    .filter(b => !used.has(b.id))
    .filter(b => score(b) >= SETTINGS.commonMinFit)
    .map(b => ({ book: b, score: weakest(b) }))
    .filter(p => p.score >= SETTINGS.commonMinWeakest)   // no random filler
    .sort((x, y) => y.score - x.score)
    .slice(0, SETTINGS.commonGroundResults);
  return {
    terms: terms.slice(0, SETTINGS.maxTerms),
    recommendations: picks.map(p => ({ book: p.book, score: p.score, terms: sharedTerms(db, liked, p.book) })),
  };
}


// ---------- shared terms (why a book was recommended) ----------

// The most specific genres that every book in the list has (top-level genres left out).
function sharedGenreIds(db, books, namedFor = null) {
  const ids = Object.keys(books[0].tagVector)
    .filter(id => !db.genreById[id].broad)                  // "Fantasy" alone says too little
    .filter(id => namedFor ? namedFor.ownTags.has(id)       // use the recommended book's own wording
                           : books.some(b => b.ownTags.has(id)))  // or at least one book's own tag
    .filter(id => books.every(b => b.tagVector[id]));
  // drop a genre when a more specific shared genre sits under it
  const specific = ids
    .filter(id => !ids.some(other => parentsOf(db.genreById[other]).includes(id)))
    .sort((a, b) => db.depthOf(b) - db.depthOf(a));
  // of two linked genres (existentialism / existentialist fiction) keep only the first
  return specific.filter((id, i) => !specific.slice(0, i).some(prev => (db.linked[prev] || []).includes(id)));
}

// Up to maxTerms dry labels like "Dark academia", "Fast-paced", "Concrete":
// shared genres first, then metrics where the liked books and the recommendation
// are all close together and clearly high or low (most unusual first).
export function sharedTerms(db, liked, rec) {
  const genres = sharedGenreIds(db, [rec, ...liked], rec)
    .slice(0, 2)
    .map(id => db.genreById[id].name);
  const { metrics } = agreement(db, [...liked, rec]);
  return [
    ...genres,
    ...metrics.filter(worthNaming).map(m => METRIC_TERMS[m.key][m.avg >= 50 ? "high" : "low"]),
  ].slice(0, SETTINGS.maxTerms);
}

// The same for a suggestion made for a group. A bigger group rarely has one genre that every book shares,
// and traits alone say too little (three cyberpunk novels: "Fast-paced"), so then the suggested book's own
// genres that at least half the group has come first.
function groupTerms(db, liked, rec) {
  const terms = sharedTerms(db, liked, rec);
  if (sharedGenreIds(db, [rec, ...liked], rec).length) return terms;
  const had = id => liked.filter(b => b.ownTags.has(id)).length;
  const ids = rec.primary.filter(id => !db.genreById[id].broad && had(id) * 2 >= liked.length)
    .sort((a, b) => had(b) - had(a)).slice(0, 2);
  return [...ids.map(id => db.genreById[id].name), ...terms].slice(0, SETTINGS.maxTerms);
}

// A short name for a group, from its strongest specific genres.
function clusterLabel(db, center, group) {
  const ids = Object.entries(center.tagVector)
    .filter(([id]) => !db.genreById[id].broad)
    .filter(([id]) => group.some(b => b.ownTags.has(id)))   // skip genres only reached through links
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([id]) => db.genreById[id].name);
  return ids.join(" · ") || "Mixed";
}

// ---------- a reader's taste, from their ratings ----------

// A book's most distinctive traits: the metrics where it sits furthest from the catalogue
// average (measured in standard deviations, so a scale where most books score low, like humor,
// only counts when the book really stands out). Returns [{ key, term, value, high, ends, at }]: ends are the
// words for low and high, at is where the book sits between them (0-1: the share of books that score lower).
export function bookTraits(db, book, n = 4) {
  return ALL_METRICS.filter(key => book.metrics[key] != null)
    .map(key => {
      const value = book.metrics[key], high = value > db.metricMeans[key];
      return { key, value, high, z: Math.abs(value - db.metricMeans[key]) / db.metricSpread[key],
               term: METRIC_TERMS[key][high ? "high" : "low"] };
    })
    .filter(t => t.z >= 0.75)
    .filter(t => t.high || !["prescriptiveness", "rigor"].includes(t.key))  // "not preachy" isn't a trait worth naming
    .sort((a, b) => b.z - a.z)
    .slice(0, n)
    .map(t => {
      const k = ALL_METRICS.indexOf(t.key);
      let lower = 0, same = 0, count = 0;
      for (const [v, n] of scoreCounts(db.books)[k]) {
        count += n;
        if (v < t.value) lower += n; else if (v === t.value) same += n;
      }
      return { ...t, ends: [METRIC_TERMS[t.key].low, METRIC_TERMS[t.key].high], at: (lower + same / 2) / count };
    });
}

// ratings: [{ book, stars }] (stars 1-10). Each book counts by how much more (or less) than
// the reader's own average they liked it, so "rates bleak books highest" means what it says.
// Traits are read from tasteMetrics, so a level the book's genres explain counts for less: a reader
// who rates grimdark above romance is "bleak" only as far as their grimdark is bleak for grimdark.
// Returns { words: ["bleak", ...], genres: [genre ids] } or null with too few ratings.
export function readerTaste(db, ratings, minRatings = 5) {
  if (ratings.length < minRatings) return null;
  prepareTaste(db, ratings.map(r => r.book));
  const mean = ratings.reduce((s, r) => s + r.stars, 0) / ratings.length;
  let weighted = ratings.map(r => ({ ...r, w: r.stars - mean }));
  if (weighted.every(r => r.w === 0)) weighted = weighted.map(r => ({ ...r, w: 1 }));  // all rated the same

  const traits = [];
  for (const key of ALL_METRICS) {
    let sum = 0, total = 0;
    for (const { book, w } of weighted) {
      const v = book.tasteMetrics[key];
      if (v == null) continue;
      sum += w * (v - db.metricMeans[key]);
      total += Math.abs(w);
    }
    if (total) traits.push({ key, lean: sum / total });
  }
  const words = traits.filter(t => Math.abs(t.lean) >= 6)
    .sort((a, b) => Math.abs(b.lean) - Math.abs(a.lean)).slice(0, 3)
    .map(t => METRIC_WORDS[t.key][t.lean > 0 ? "high" : "low"]);

  // genres of the books rated at or above the reader's average, most frequent first
  const counts = {};
  for (const { book, w } of weighted) if (w >= 0) for (const g of book.primary) counts[g] = (counts[g] || 0) + 1;
  const genres = Object.entries(counts).filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);

  return words.length || genres.length ? { words, genres } : null;
}
