// start.js - the Start here page: a hand-picked pool of acclaimed but approachable books,
// and a short optional quiz that picks from it. The pool lives in data/start.json.

const NONFICTION_ROOTS = new Set(["philosophy", "religion_and_spirituality", "history", "social_sciences",
  "science_and_nature", "life_writing", "narrative_nonfiction", "essays_criticism_and_culture", "self_help_and_practical"]);
const SHORT_FORMS = new Set(["novella", "short_stories", "play", "picture_book", "poetry"]);

export async function loadStart(db) {
  const response = await fetch("data/start.json");
  if (!response.ok) throw new Error("Couldn't load the Start here books.");
  const start = await response.json();
  const bySlug = Object.fromEntries(db.books.map(b => [b.slug, b]));
  const pick = slugs => [...new Set(slugs)].map(s => bySlug[s]).filter(Boolean);   // unscored books are skipped
  return { shelf: pick(start.shelf || []), pool: pick([...(start.shelf || []), ...(start.pool || [])]) };
}

// each answer nudges books by their scores (0-100) or by what they are
export const QUIZ = [
  {
    id: "mood", question: "What are you in the mood for?",
    answers: [
      { label: "A story that grips me", note: "gripping", score: b => m(b, "momentum") },
      { label: "Something that makes me think", note: "thought-provoking", score: b => (m(b, "abstraction") + m(b, "interiority")) / 2 },
      { label: "Something that hits me hard", note: "emotional", score: b => m(b, "emotional_intensity") },
      { label: "Something funny", note: "funny", score: b => m(b, "humor") * 1.3 },
    ],
  },
  {
    id: "world", question: "Where should it take you?",
    answers: [
      { label: "Real life, people like us", note: "real life", score: b => roots(b).has("literary_and_realist_fiction") || roots(b).has("romance") ? 1 : 0, filter: true },
      { label: "A mystery to solve", note: "a mystery", score: b => roots(b).has("mystery_crime_and_thriller") ? 1 : 0, filter: true },
      { label: "Other worlds", note: "other worlds", score: b => ["science_fiction", "fantasy", "epic_and_myth"].some(r => roots(b).has(r)) ? 1 : 0, filter: true },
      { label: "Somewhere scary", note: "scary", score: b => roots(b).has("horror") || m(b, "tone") > 80 ? 1 : 0, filter: true },
      { label: "A true story", note: "true", score: b => [...roots(b)].some(r => NONFICTION_ROOTS.has(r)) ? 1 : 0, filter: true },
      { label: "Surprise me", note: null, score: () => 0.5 },
    ],
  },
  {
    id: "tone", question: "How dark can it get?",
    answers: [
      { label: "Keep it warm", note: "warm", score: b => 1 - m(b, "tone") },
      { label: "A bit of both", note: null, score: b => 1 - Math.abs(m(b, "tone") - 0.5) * 2 },
      { label: "Dark is fine", note: "dark", score: b => m(b, "tone") },
    ],
  },
  {
    id: "length", question: "How much time do you have?",
    answers: [
      { label: "Something I can finish this week", note: "short", score: b => SHORT_FORMS.has(b.form) ? 1 : 0.15 },
      { label: "I'm happy to settle in", note: null, score: () => 0.5 },
    ],
  },
];

// answers: { questionId: answerIndex }. Returns the best n books, each with what it matched.
export function quizPicks(db, pool, answers, n = 12) {
  ROOT_CACHE.db = db;
  const chosen = QUIZ.filter(q => answers[q.id] != null).map(q => ({ q, a: q.answers[answers[q.id]] }));
  const weight = { mood: 2, world: 3, tone: 1.5, length: 1.5 };
  return pool
    .map(book => {
      let score = 0, misses = 0;
      for (const { q, a } of chosen) {
        const s = a.score(book);
        if (a.filter && s === 0) misses++;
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

const ROOT_CACHE = { db: null, map: new Map() };
function roots(book) {
  if (ROOT_CACHE.map.has(book.id)) return ROOT_CACHE.map.get(book.id);
  const g = ROOT_CACHE.db.genreById;
  const top = id => (g[id] && g[id].parent ? top(g[id].parent) : id);
  const set = new Set([...(book.primary || [])].map(top));
  ROOT_CACHE.map.set(book.id, set);
  return set;
}
