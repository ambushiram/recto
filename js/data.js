// data.js - loads the JSON files once and prepares them for the engine.

import { prepare, keepOnFirstUse, ALL_METRICS } from "./engine.js";
import { slugify, setDimNames, listItem } from "./ui.js";

// data/x.json with its fingerprint (?v=...) from the page's import map (see scripts/stamp.py),
// so browsers fetch a fresh copy after a push. Without a map it's just data/x.json.
export function dataUrl(name) {
  try { return import.meta.resolve(`../data/${name}`); } catch { return `data/${name}`; }
}

let loading = null;   // the load in progress (or done), shared by everything on the page

// The header's search and the page itself both ask for the data at the same moment;
// keeping the promise (not the finished result) means the files are fetched and prepared once.
export function loadData() {
  if (!loading) loading = load().catch(error => { loading = null; throw error; });  // a failed load can be retried
  return loading;
}

async function getJson(name, optional = false) {
  const response = await fetch(dataUrl(name));
  if (response.ok) return response.json();
  if (optional) return null;
  throw new Error(`Could not load data/${name}`);
}

let coverFirst = null;   // the book whose cover load() asks for before anything else
export const wantCover = id => { coverFirst = id; };   // for a page that knows its book before the catalogue is there

async function load() {
  const [packed, genres, names, covers, lists, featured, labels] = await Promise.all([
    getJson("books.json"), getJson("genres.json"), getJson("series.json"),
    ...["covers.json", "lists.json", "featured.json", "content_labels.json"].map(name => getJson(name, true)),
  ]);
  // asked for before the work below, so it's on its way meanwhile
  const first = coverFirst && coverAddress(coverFirst, covers);
  if (first) { new Image().src = first; await null; }   // the browser sends the request at the next pause
  const books = unpackBooks(packed), series = unpackSeries(names, books);
  const explicit = new Set(labels?.explicit || []);   // book ids labelled "Explicit sex"
  const minors = new Set(labels?.minors || []);       // book ids with the note about minors (book page only, never a filter)
  for (const book of books) {
    book.cover = coverAddress(book.id, covers);   // null when it has none
    book.explicit = explicit.has(book.id);
    book.minors = minors.has(book.id);
  }
  books.sort((a, b) => a.title.localeCompare(b.title));
  const db = prepare(books, genres, series);
  db.genres = genres;
  setDimNames(genres);
  db.people = packed.people;   // scripts/people.py site() says what's in it
  onFirstUse(db, "authorPages", () => authorPages(db));

  // lists, front-page picks and a few pages refer to books by slug (made from title and author, the
  // same way as common.py book_slug); looked up on first use. Any that aren't in the catalogue are dropped.
  onFirstUse(db, "bySlug", () => bySlug(books, b => keyOf(packed.people.printed[b.author] || b.author)));
  // db.lists: incunable's own lists, and the cards for readers' lists on the front page (those have reader_list).
  // A list can hold a whole series as one entry ({ series: 66, first: slug of the book whose cover it shows }).
  // items: every entry (ui.js listItem); books: the book, or the series' first book, of each
  onFirstUse(db, "lists", () => (lists || []).map(l => {
    const items = l.books.map(x => typeof x === "string" ? listItem(db, { book: db.bySlug[x] })
      : listItem(db, { ...x, first: db.bySlug[x.first] })).filter(Boolean);
    return { ...l, items, books: items.map(x => x.book) };
  }));
  onFirstUse(db, "listById", () => Object.fromEntries(db.lists.filter(l => l.id).map(l => [l.id, l])));
  onFirstUse(db, "featured", () => (featured || []).map(f => ({ ...f, book: db.bySlug[f.book] })).filter(f => f.book));
  return db;
}

// slugify for bylines: working one out takes a moment, and a writer's books share it, so each is kept
const keys = new Map();
function keyOf(author) {
  if (!keys.has(author)) keys.set(author, slugify(author));
  return keys.get(author);
}

// bySlug[title__author] -> the book. Finds the author's books first, so only their titles are slugged: doing it
// for every book took 0.08 seconds on a phone, on each page that shows a list.
function bySlug(books, authorKey) {
  const byAuthor = new Map();
  for (const book of books) {
    const key = authorKey(book);
    if (byAuthor.has(key)) byAuthor.get(key).push(book); else byAuthor.set(key, [book]);
  }
  return new Proxy({}, { get(_, slug) {
    const [title, author] = String(slug).split("__");
    return byAuthor.get(author)?.findLast(book => slugify(book.title) === title);
  } });
}

function onFirstUse(object, name, make) {
  Object.defineProperty(object, name, { configurable: true, enumerable: true, get() {
    const value = make();
    Object.defineProperty(object, name, { value, enumerable: true });
    return value;
  } });
}

// The letters scores are packed as: A = 0, B = 5 ... U = 100; "-" (and anything else) = no score
const SCORES = Float64Array.from({ length: 128 }, (_, c) => c >= 65 && c <= 85 ? (c - 65) * 5 : NaN);

// books.json comes packed: see scripts/common.py site_books for what each column holds.
// Every page unpacks every book, so what takes time per book (genres, scores) waits until it's asked for.
export function unpackBooks(p) {
  let scoreNames, columns, compared;   // from scores.json (loadScores); until it's there, nothing may ask for a score
  const needScores = () => { if (!columns) throw new Error("Scores asked for before loadScores(db)"); };
  const score = (column, i) => SCORES[column.charCodeAt(i)];
  const roles = new Map(Object.entries(p.people.roles).flatMap(([label, ids]) => ids.map(id => [id, label])));
  const primary = p.primary.split(","), influence = p.influence.split(",");
  const tags = letters => Array.from(letters, c => p.genres[c.charCodeAt(0) - 48]);

  let known = 0;   // how many of the authors have come up

  function Book(i, id) {
    this.id = id;
    this.title = p.title[i];
    this.author = p.authors[(p.author[i] || ++known) - 1];
    this.year = p.year[i];
    this.forms = p.form_sets[p.forms[i]];
    this.audience = p.audiences[p.audience[i]];
    this.languages = p.language_sets[p.languages.charCodeAt(i) - 48];   // codes; names are in genres.json
    this.series_id = p.series[i] || null;
    this.series_position = p.position[i];
    this.place = i;   // its place in the columns
  }
  keepOnFirstUse(Book.prototype, {
    // the people in the byline: [{ name, key of their author page }]; two who always write together are one entry
    people: book => (p.people.credits[book.author] || [[book.author, keyOf(book.author)]]).map(([name, key]) => ({ name, key })),
    role: book => roles.get(book.id) || "",   // "Edited by" or "Translated by", for anthologies and translations
    primary: book => tags(primary[book.place]),
    influence: book => tags(influence[book.place]),
    metrics: book => {
      needScores();
      return Object.fromEntries(scoreNames.map((name, k) => {
        const v = score(columns[k], book.place);
        return [name, v === v ? v : null];
      }));
    },
    // the scores as engine.js compares them: a number list in the order of ALL_METRICS
    metricList: book => {
      needScores();
      const list = new Float64Array(compared.length);
      for (let k = 0; k < list.length; k++) list[k] = score(compared[k], book.place);
      return list;
    },
  });

  let id = 0;
  const books = p.id.map((step, i) => new Book(i, id += step));
  // how many books have each genre (as a genre or an influence), for engine.js: one letter per tag, so counting
  // the letters is far quicker than opening every book
  const letters = new Uint32Array(p.genres.length + 48);
  for (const text of [p.primary, p.influence]) for (let i = 0; i < text.length; i++) if (text[i] !== ",") letters[text.charCodeAt(i)]++;
  // and how many have each score, per metric in the order of ALL_METRICS: [[score, books], ...]
  onFirstUse(books, "scoreCounts", () => (needScores(), compared).map(column => {
    const found = new Uint32Array(128);
    for (let i = 0; i < column.length; i++) found[column.charCodeAt(i)]++;
    return Array.from(found, (n, c) => [SCORES[c], n]).filter(([value, n]) => n && value === value);
  }));
  // one score of one book (NaN: none), without opening its other twelve: a trait filter asks this of every book
  books.scoreOf = (book, key) => (needScores(), score(p.scores[key], book.place));
  books.addScores = metrics => {
    p.scores = metrics;
    scoreNames = Object.keys(metrics); columns = Object.values(metrics); compared = ALL_METRICS.map(name => metrics[name]);
  };
  books.tagCounts = Object.fromEntries(p.genres.map((g, i) => [g, letters[i + 48]]));
  return books;
}

// Every author page: key -> { key, name, names: every name its books carry, books }. With `only`, just that key's
function authorPages(db, only) {
  const pages = new Map();
  for (const book of db.books) for (const { name, key } of book.people) {
    if (only !== undefined && key !== only) continue;
    let page = pages.get(key);
    if (!page) pages.set(key, page = { key, name: "", names: [], books: [], ...db.people.pages[key] });
    if (!page.names.includes(name)) page.names.push(name);
    if (!page.books.includes(book)) page.books.push(book);
  }
  for (const page of pages.values()) page.name ||= page.names.length > 1 && page.names.find(name => slugify(name) === page.key) || page.names[0];
  return pages;
}

// The author page a name or an address stands for. Addresses from before joint names were split lead to the
// first writer, a person's other name to the page they have.
export function authorPage(db, name) {
  const key = slugify(name), own = authorPages(db, key).get(key);   // one page: making all of them held up the first screen
  if (own) return own;
  const book = db.books.find(b => slugify(db.people.printed[b.author] || b.author) === key);
  const person = book?.people[0] || db.books.flatMap(b => b.people).find(p => slugify(p.name) === key);
  return person ? db.authorPages.get(person.key) : null;
}

// What's in an anthology (scripts/people.py contents), or null
export async function loadContents(db, book) {
  if (!db.people.contents.includes(book.id)) return null;
  const contents = await detailFile(`contents-${book.id}`);
  return contents.heading ? contents : null;   // the file couldn't be fetched
}

// The volumes of a manga or comic (data/volumes.json), or null
export async function loadVolumes(db, book) {
  if (!(book.id in db.people.volumes)) return null;
  const file = await detailFile(`volumes-${book.id}`);
  return file.volumes ? file : null;
}

// series.json has only ids and names; the volumes are the books that say they belong to it
export function unpackSeries(p, books) {
  const volumes = new Map(p.id.map(id => [id, []]));
  for (const b of books) if (b.series_id != null) volumes.get(b.series_id)?.push({ book_id: b.id, position: b.series_position, title: b.title });
  return p.id.map((id, i) => ({ id, slug: slugify(p.name[i]), name: p.name[i], volumes: volumes.get(id).sort((a, b) => a.position - b.position) }));
}

// covers.json: 4 characters of fingerprint per book id for covers kept on incunable, full addresses for the rest
function coverAddress(id, covers) {
  const mark = covers?.kept.slice(id * 4 - 4, id * 4);
  return mark && mark !== "----" ? `covers/${id}.webp?v=${mark}` : covers?.elsewhere[id] || null;
}

// Taglines and cover colours come in small files of 100 books each (scripts/common.py save_site_details),
// fetched only for the books a page shows: await loadDetails(books) before using book.tagline or book.color.
// A page that knows its book's id before the catalogue is there can start early: loadDetails([{ id }]).
const DETAILS_PER_FILE = 100, SERIES_PER_FILE = 20;
const detailFiles = new Map();   // file name -> the file, being fetched or there
function detailFile(name) {
  const [folder, version] = dataUrl("details").split("?");
  // without its file a book just has no tagline or colour; the next page tries again
  if (!detailFiles.has(name)) detailFiles.set(name, fetch(`${folder}/${name}.json${version ? "?" + version : ""}`)
    .then(r => r.ok ? r.json() : {}).catch(() => ({})));
  return detailFiles.get(name);
}
export async function loadDetails(books) {
  await Promise.all(books.map(async book => {
    const [tagline, color, authorText] = (await detailFile(Math.floor(book.id / DETAILS_PER_FILE)))[book.id] || [];
    book.tagline = tagline || "";
    book.color = color || null;
    book.authorTexts = authorText || {};   // { author page: the lines about them }, kept with each page's first book
  }));
}
// the same for a series page: the series' description and its volumes' taglines, from one file
export async function loadSeriesDetails(series, volumes) {
  const { text = "", taglines = {} } = (await detailFile(`series-${Math.floor(series.id / SERIES_PER_FILE)}`))[series.id] || {};
  series.description = text;
  for (const book of volumes) book.tagline = taglines[book.id] || "";
}

// Files only some pages need, so the others don't wait for them: await loadExtra(db, "genre_descriptions") in the page
// (stamp.py finds that line and has the browser fetch the file early).
const EXTRAS = {
  // short descriptions (from scripts/describe.py), keyed by genre id
  genre_descriptions: (db, texts) => { for (const node of db.genres.nodes) node.description = texts[node.id]?.text || ""; },
};
export async function loadExtra(db, name) {
  EXTRAS[name](db, await getJson(`${name}.json`, true) || {});
}

// The books' scores are a file of their own (scripts/common.py site_scores), because most pages show their first screen
// without them. await loadScores(db) before anything that compares books or names traits: engine.js, trait filters.
// Pages that need them at once are in stamp.py SCORES_EARLY, so that the browser fetches them early.
let scores = null;
export function loadScores(db) {
  return scores ||= getJson("scores.json").then(found => db.books.addScores(found)).catch(error => { scores = null; throw error; });
}

// reads ?id=12 or ?books=1,2,3 from the address bar
export function param(name) {
  return new URLSearchParams(location.search).get(name);
}
