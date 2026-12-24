// start.js - the Start here page: a hand-picked pool of acclaimed but approachable books,
// and a short optional quiz that picks from it. The pool lives in data/start.json.

import { dataUrl } from "./data.js";
import { lineage } from "./engine.js";

const SHORT_FORMS = new Set(["novella", "short_stories", "play", "picture_book", "poetry"]);
const isShort = b => b.forms.some(f => SHORT_FORMS.has(f));

let file = null;   // start.json, being fetched or there
export function loadStartFile() {
  file ??= fetch(dataUrl("start.json")).then(response => response.ok ? response.json() : null, () => null);
  return file;
}

export async function loadStart(db) {
  const start = await loadStartFile();
  if (!start) { file = null; throw new Error("Couldn't load the Start here books."); }
  TAG_CACHE.db = db;
  // the site's copy brings the books' taglines (scripts/common.py site_start)
  for (const [slug, tagline] of Object.entries(start.taglines || {})) if (db.bySlug[slug]) db.bySlug[slug].tagline = tagline;
  const pick = slugs => [...new Set(slugs)].map(s => db.bySlug[s]).filter(Boolean);   // unscored books are skipped
  return { shelf: pick(start.shelf || []), pool: pick([...(start.shelf || []), ...(start.pool || [])]) };
}

// Each answer nudges books by their scores (0-100) or by what they are (notes/2026-12-18-start-quiz.md).
// `fits` says whether a book clearly matches the answer: the quiz's book list keeps at least 10 behind each one (t35).
// At most 5 answers per question (Iram, 18 Dec 2026). Q1 is the mood, Q2 the setting.
// `filter` answers push books that score 0 to the back; `miss` does the same for books that clearly don't fit.
// "Keep it light" misses anything on the bleak half of the tone scale (19 Dec 2026): as a plain nudge it lost to
// "Moves me", whose most intense books are also the bleakest (The Kite Runner came up for moving + like here + light).
export const QUIZ = [
  {
    id: "mood", question: "What are you in the mood for?",
    answers: [
      { label: "Can't put it down", note: "page-turners", score: b => Math.min(1, m(b, "momentum") + (has(b, "mystery_crime_and_thriller") ? 0.15 : 0)), fits: (db, b) => m(b, "momentum") >= 0.7 },
      { label: "Makes me think", note: "to think about", score: b => (m(b, "abstraction") + m(b, "interiority")) / 2, fits: (db, b) => (m(b, "abstraction") + m(b, "interiority")) / 2 >= 0.65 },
      { label: "Moves me", note: "moving", score: b => m(b, "emotional_intensity"), fits: (db, b) => m(b, "emotional_intensity") >= 0.75 },
      { label: "Makes me laugh", note: "funny", score: b => m(b, "humor") * 1.3, fits: (db, b) => m(b, "humor") >= 0.55 },
      { label: "Scares me", note: "scary", score: b => has(b, "horror") ? 1 : m(b, "tone") * m(b, "emotional_intensity"), fits: (db, b) => has(b, "horror") || (m(b, "tone") >= 0.85 && m(b, "emotional_intensity") >= 0.7) },
    ],
  },
  {
    id: "world", question: "Where should it take you?",
    answers: [
      { label: "Somewhere like here", note: "like here", score: b => isHere(b) ? 1 : 0, fits: (db, b) => isHere(b), filter: true },
      { label: "Back in time", note: "back in time", score: b => isPast(b) ? 1 : 0, fits: (db, b) => isPast(b), filter: true },
      { label: "Another world", note: "another world", score: b => has(b, "fantasy") || has(b, "epic_and_myth") ? 1 : 0, fits: (db, b) => has(b, "fantasy") || has(b, "epic_and_myth"), filter: true },
      { label: "The future", note: "the future", score: b => has(b, "science_fiction") ? 1 : 0, fits: (db, b) => has(b, "science_fiction"), filter: true },
      { label: "Anywhere", note: null, score: () => 0.5 },
    ],
  },
  {
    id: "tone", question: "How dark can it get?",
    answers: [
      { label: "Keep it light", note: "light", score: b => 1 - m(b, "tone"), fits: (db, b) => m(b, "tone") <= 0.35, miss: b => m(b, "tone") >= 0.5 },
      { label: "A bit of darkness is fine", note: null, score: b => 1 - Math.abs(m(b, "tone") - 0.5) * 2 },
      { label: "As dark as it gets", note: "dark", score: b => m(b, "tone"), fits: (db, b) => m(b, "tone") >= 0.75 },
    ],
  },
  {
    id: "length", question: "How much time have you got?",
    answers: [
      { label: "A few evenings", note: "short", score: b => isShort(b) ? 1 : 0.15, fits: (db, b) => isShort(b) },
      { label: "A few weeks", note: null, score: () => 0.5 },
    ],
  },
];

// Settings. The catalogue doesn't know when a book is set, so (Iram's call, 18 Dec 2026):
// back in time = historical fiction or war, or anything realistic, true or horror written before 1945 (Dracula, Meditations);
// Old horror counts even when it is also SF (Frankenstein, tagged science fiction since the 19 Dec retag).
// like here = realistic or true and written from 1945 on. Fantasy, SF and myth are neither; newer horror isn't "like here".
// Magical realism isn't "like here" either (Iram, 19 Dec 2026: Life of Pi).
const PAST_BEFORE = 1945;
const FANTASTICAL = ["fantasy", "science_fiction", "epic_and_myth"];
const REALISTIC = ["literary_and_realist_fiction", "society_and_identity", "modernist_and_experimental", "romance", "mystery_crime_and_thriller", "adventure_and_survival", "war", "comedy"];
const fantastical = b => FANTASTICAL.some(t => has(b, t));
const realistic = b => REALISTIC.some(t => has(b, t));
const trueStory = b => b.side === "nonfiction";   // from the book's forms (engine prepare)
function isPast(b) { return (has(b, "horror") && b.year < PAST_BEFORE) || (!fantastical(b) && (has(b, "historical_fiction") || has(b, "war") || ((realistic(b) || trueStory(b)) && b.year < PAST_BEFORE))); }
function isHere(b) { return !fantastical(b) && !has(b, "horror") && !has(b, "magical_realism") && !isPast(b) && (realistic(b) || trueStory(b)); }

// answers: { questionId: answerIndex }. Returns the best n books, each with what it matched.
export function quizPicks(db, pool, answers, n = 12) {
  TAG_CACHE.db = db;
  const chosen = QUIZ.filter(q => answers[q.id] != null).map(q => ({ q, a: q.answers[answers[q.id]] }));
  const weight = { mood: 2, world: 3, tone: 1.5, length: 1.5 };
  return pool
    .map(book => {
      let score = 0, misses = 0;
      for (const { q, a } of chosen) {
        const s = a.score(book);
        if ((a.filter && s === 0) || a.miss?.(book)) misses++;
        score += weight[q.id] * s;
      }
      // a light shuffle so retaking the quiz doesn't always give the identical list
      return { book, score: score - misses * 10 + Math.random() * 0.4 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(x => x.book);
}

export function quizSummary(answers) {
  return QUIZ.map(q => answers[q.id] != null ? q.answers[answers[q.id]].note : null).filter(Boolean);
}

const m = (book, key) => (book.metrics[key] ?? 50) / 100;

const TAG_CACHE = { db: null, map: new Map() };
// is `id` one of the book's genres (not influences), at any depth? ("is it horror?")
function has(book, id) {
  if (!TAG_CACHE.map.has(book.id)) {
    const g = TAG_CACHE.db.genreById, set = new Set();
    for (const t of book.primary || []) for (const id of lineage(g, t).keys()) set.add(id);
    TAG_CACHE.map.set(book.id, set);
  }
  return TAG_CACHE.map.get(book.id).has(id);
}
