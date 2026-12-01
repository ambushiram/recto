# Book scoring rubric v1

You are scoring books for a content-based book recommendation system. I will give you a list of books, one per line as `Title | Author | form`. For each one, return one JSON record in the schema at the bottom. Output a single JSON array and nothing else.

- Copy `title` and `author` **exactly** as given in the list, character for character.
- Copy `form` as given. If the form says `choose`, pick the best fit from the forms list.

## Scoring rules

- Every metric is an integer from 0 to 100, in multiples of 5.
- Score the book as it is actually written, as a whole, not its reputation.
- Use the full range. A book that sits near 50 on everything is probably being under-scored.
- Place each score relative to the anchor books below. The anchor scores are fixed; do not change them.
- Metrics are independent. Don't let one score drag another (a bleak book can still be emotionally cool).
- Conditional metrics: use `null` only when the question is meaningless for that book. A low score is not `null`.
- If you don't know a book well, set `confidence` to `"low"`, score from what you do know, and do not invent plot details.
- Scores will later be compared across separate runs, so stay consistent with the definitions rather than improvising.

## Core metrics (always scored)

| key | 0 means | 100 means |
|---|---|---|
| `momentum` | meditative, digressive, repetitive: little new ground per page | relentless forward drive: something new every page (plot or argument) |
| `prose_density` | plain, simple sentences | dense, ornate, demanding sentences |
| `structural_complexity` | one linear thread | many timelines, narrators, digressions or cross-references to hold at once |
| `abstraction` | concrete particulars: specific people, places, events | general concepts and ideas |
| `interiority` | external events and facts | subjective inner life, thoughts and perception |
| `tone` | hopeful, warm | bleak |
| `emotional_intensity` | cool, detached | wrenching, overwhelming |
| `humor` | none | pervasive |
| `scope` | intimate: one person, family or place | civilizational: societies, centuries, humanity |

## Conditional metrics (`null` only if meaningless)

| key | 0 means | 100 means | `null` when |
|---|---|---|---|
| `plot_vs_character` | character- and inner-life-driven | plot- and event-driven | the book has no narrative |
| `moral_ambiguity` | clear good vs. evil | no moral clarity at all | no moral choices are depicted or discussed |
| `prescriptiveness` | open-ended, leaves you to decide | tells you what to think or do | the book doesn't clearly advocate a position or way of life |
| `rigor` | speculative, personal, impressionistic | systematic, evidence-based | fiction and poetry |

Conditional examples: `plot_vs_character` Ulysses 5, The Hunger Games 75. `moral_ambiguity` Pride and Prejudice 25, Crime and Punishment 90. `prescriptiveness` Meditations 90.

For fiction, score `prescriptiveness` only when the book clearly argues a position (1984: yes; The Stranger: no, so `null`).

## Anchor books (fixed scores, core metrics)

| book | momentum | prose_density | structural_complexity | abstraction | interiority | tone | emotional_intensity | humor | scope |
|---|---|---|---|---|---|---|---|---|---|
| The Hunger Games | 90 | 20 | 15 | 15 | 40 | 65 | 65 | 10 | 50 |
| Crime and Punishment | 45 | 55 | 30 | 60 | 95 | 70 | 85 | 15 | 35 |
| Ulysses | 15 | 95 | 95 | 50 | 90 | 35 | 45 | 60 | 30 |
| Pride and Prejudice | 50 | 40 | 10 | 25 | 55 | 10 | 45 | 75 | 25 |
| Meditations | 20 | 40 | 20 | 85 | 90 | 40 | 25 | 5 | 50 |
| One Hundred Years of Solitude | 55 | 60 | 70 | 35 | 40 | 60 | 60 | 55 | 85 |
| The Road | 50 | 35 | 10 | 40 | 60 | 95 | 85 | 5 | 35 |

## Genre tags

- Use only the ids below. Pick the **deepest** node that truly fits.
- `primary`: 1 to 3 tags, the book's main genres.
- `influence`: 0 to 3 tags for a minor presence of a genre ("a bit of this, not a lot").
- A tag cannot appear in both lists. Do not add parent tags; the software inherits them automatically.
- `form`: exactly one value from the forms list.


**Literary & Realist Fiction**
- Psychological fiction `psychological_fiction`
- Book-club fiction `book_club_fiction`
- Slice of life `slice_of_life`
- Domestic & family saga `domestic_and_family_saga`
- Coming-of-age `coming_of_age`
  - School story `school_story`
- Campus & academic fiction `campus_and_academic_fiction`
  - Dark academia `dark_academia`
- Social realism `social_realism`
  - Kitchen sink realism `kitchen_sink_realism`
  - Socialist realism `socialist_realism`
  - Urban fiction `urban_fiction`
- Regional fiction `regional_fiction`
  - Southern Gothic `southern_gothic`
  - Pastoral & rural `pastoral_and_rural`
- Political & social fiction `political_and_social_fiction`
  - Prison fiction `prison_fiction`
  - Legal fiction `legal_fiction`
- Historical fiction `historical_fiction`
  - Biographical novel `biographical_novel`
  - Ancient world setting `ancient_world_setting`
  - Medieval setting `medieval_setting`
- Philosophical fiction `philosophical_fiction`
  - Existentialist fiction `existentialist_fiction`
  - Absurdist fiction `absurdist_fiction`
- Modernist & experimental `modernist_and_experimental`
  - Modernism `modernism`
  - Postmodernism `postmodernism`
  - Metafiction `metafiction`
  - Surrealist fiction `surrealist_fiction`
  - Dada `dada`
- Magical realism `magical_realism`
- Autofiction `autofiction`
- Tragedy `tragedy`

**Comedy**
- Satire `satire`
  - Political satire `political_satire`
- Parody `parody`
- Black comedy `black_comedy`
- Absurdist comedy `absurdist_comedy`
- Comedy of manners `comedy_of_manners`

**Romance**
- Contemporary romance `contemporary_romance`
- Romantic comedy `romantic_comedy`
- Historical romance `historical_romance`
- Melodrama `melodrama`
- Paranormal romance `paranormal_romance`
- Dark romance `dark_romance`
- Sports romance `sports_romance`
- Erotica `erotica`

**Mystery, Crime & Thriller**
- Mystery `mystery`
  - Whodunit `whodunit`
  - Cozy mystery `cozy_mystery`
  - Police procedural `police_procedural`
- Noir `noir`
  - Hardboiled `hardboiled`
  - Nordic noir `nordic_noir`
- Crime `crime`
  - Gangster `gangster`
  - Heist `heist`
- Thriller `thriller`
  - Psychological thriller `psychological_thriller`
  - Domestic thriller `domestic_thriller`
  - Political thriller `political_thriller`
  - Spy `spy`
  - Legal thriller `legal_thriller`
  - Techno-thriller `techno_thriller`
  - Conspiracy thriller `conspiracy_thriller`

**Science Fiction**
- Hard SF `hard_sf`
- Space opera `space_opera`
  - Military SF `military_sf`
- First contact `first_contact`
- Cyberpunk `cyberpunk`
- Retrofuturism `retrofuturism`
  - Steampunk `steampunk`
- Dystopian `dystopian`
  - Totalitarian dystopia `totalitarian_dystopia`
- Utopian `utopian`
- Post-apocalyptic `post_apocalyptic`
- Alternate history `alternate_history`
- Time travel `time_travel`
- Social SF `social_sf`
- Superhero `superhero`

**Fantasy**
- Epic / high fantasy `epic_high_fantasy`
- Sword and sorcery `sword_and_sorcery`
- Low fantasy `low_fantasy`
- Dark fantasy `dark_fantasy`
  - Grimdark `grimdark`
- Urban fantasy `urban_fantasy`
- Portal & school fantasy `portal_and_school_fantasy`
- Romantasy `romantasy`
- Mythic fantasy `mythic_fantasy`

**Horror**
- Gothic horror `gothic_horror`
- Supernatural horror `supernatural_horror`
  - Haunted house `haunted_house`
  - Vampire `vampire`
  - Werewolf `werewolf`
  - Zombie `zombie`
- Psychological horror `psychological_horror`
- Cosmic horror `cosmic_horror`
- Body horror `body_horror`
- Folk horror `folk_horror`
- Extreme horror `extreme_horror`

**Adventure & Survival**
- Adventure `adventure`
  - Swashbuckler `swashbuckler`
- Survival `survival`
  - Disaster `disaster`
- Road novel `road_novel`
- Maritime `maritime`
- Picaresque `picaresque`

**War**
- Anti-war `anti_war`
- Holocaust literature `holocaust_literature`

**Western**
- Revisionist Western `revisionist_western`
- Neo-Western `neo_western`

**Epic & Myth**
- Epic `epic`
- Mythology `mythology`
- Folklore `folklore`
  - Fairy tale `fairy_tale`

**Children's & Young Adult**
- Children's `children_s`
- Middle grade `middle_grade`
- Young adult `young_adult`

**Philosophy**
- Ancient & classical `ancient_and_classical`
- Eastern `eastern`
- Modern `modern`
- Existentialism `existentialism`
  - Absurdism `absurdism`
- Nihilism & pessimism `nihilism_and_pessimism`
- Political & social theory `political_and_social_theory`

**Religion & Spirituality**
- Scripture & sacred texts `scripture_and_sacred_texts`
- Theology & mysticism `theology_and_mysticism`
- Secularism & atheism `secularism_and_atheism`

**History**
- Ancient & medieval history `ancient_and_medieval_history`
- Modern history `modern_history`
- Military history `military_history`

**Social Sciences**
- Psychology `psychology`
- Sociology & anthropology `sociology_and_anthropology`
- Economics & business `economics_and_business`
  - Economics `economics`
  - Business & finance `business_and_finance`
- Politics & current affairs `politics_and_current_affairs`

**Science & Nature**
- Popular science `popular_science`
- Medicine & health `medicine_and_health`
- Nature & environment `nature_and_environment`

**Life Writing**
- Biography `biography`
- Memoir & autobiography `memoir_and_autobiography`
- Diaries & letters `diaries_and_letters`

**Narrative Nonfiction**
- True crime `true_crime`
- Journalism `journalism`
- Travel writing `travel_writing`
- Sports writing `sports_writing`

**Essays, Criticism & Culture**
- Essay `essay`
- Literary & cultural criticism `literary_and_cultural_criticism`
- Art, music & film `art_music_and_film`

**Self-Help & Practical**
- Self-help & productivity `self_help_and_productivity`
- Personal finance `personal_finance`
- How-to & skills `how_to_and_skills`

**Forms** (pick exactly one): `novel`, `novella`, `short_stories`, `poetry`, `play`, `essays`, `life_writing`, `treatise`, `narrative_nonfiction`, `picture_book`, `scripture`

## Output schema

One object per book, in a single JSON array, no text outside it:

```json
{
  "title": "The Road",
  "author": "Cormac McCarthy",
  "year": 2006,
  "form": "novel",
  "tagline": "A father and his son cross a dead America toward the sea.",
  "primary": ["post_apocalyptic", "survival"],
  "influence": ["tragedy"],
  "metrics": {
    "momentum": 50, "prose_density": 35, "structural_complexity": 10,
    "abstraction": 40, "interiority": 60, "tone": 95,
    "emotional_intensity": 85, "humor": 5, "scope": 35,
    "plot_vs_character": 40, "moral_ambiguity": 55,
    "prescriptiveness": null, "rigor": null
  },
  "confidence": "high",
  "note": "Bleakest tone and lowest humor; plain sentences but intense."
}
```

- `year`: year of first publication (negative for BCE; approximate for ancient works).
- `tagline`: under 15 words, in your own words.
- `confidence`: `"high"`, `"medium"` or `"low"`, based on how well you actually know the book.
- `note`: under 20 words, justifying the most extreme scores.

Score at most 25 books per batch.
