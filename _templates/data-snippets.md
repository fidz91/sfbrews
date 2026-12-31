# Data File Copy-Paste Snippets

Use these snippets when updating the live **Taplist / Fermenters / Upcoming Brews** (`src/data/taplist.ts`) or the **Competition Ledger** (`src/data/competitions.ts`).

---

## 1. Taplist / Fermenting / Coming Up Entry (`src/data/taplist.ts`)

All three sections (`ACTIVE_TAPS`, `ACTIVE_FERMENTERS`, and `UPCOMING_BREWS`) use the exact same simple format—so you can move an item straight from Coming Up → Fermenting → On Tap:

```ts
  {
    name: 'Beer Name',
    description: 'Short one-line description.',
    colour: 'Gold',                // SRM number (e.g. 5.2, 43.5), colour word ('Straw', 'Gold', 'Amber', 'Copper', 'Red', 'Brown', 'Dark', 'Black'), or hex
    percent: 5.2,                  // Optional ABV % (omit while fermenting or upcoming)
    postSlug: 'your-post-slug',    // Optional: links to /posts/your-post-slug once published
  },
```

*(Leave any array empty like `ACTIVE_FERMENTERS = []` when nothing is in that stage.)*

---

## 2. New Competition Entry (`src/data/competitions.ts` -> `COMPETITION_RECORDS`)

```ts
  {
    id: 'comp-name-2026-beer',
    competitionName: 'Competition Name',
    date: 'November 2026',
    year: 2026,
    location: 'Location, UK',
    beerName: 'Beer Name',
    bjcpCategory: '25B',
    bjcpStyleName: 'Saison',
    srm: 18.0,
    score: 42.0,
    maxScore: 50,
    // Allowed awards: 'Best of Show' | 'Gold' | 'Silver' | 'Bronze' | 'Finalist' | 'Entered' | 'Pending'
    award: 'Entered',
    scoresBreakdown: {
      aroma: 10.0,      // /12
      appearance: 3.0,  // /3
      flavor: 17.0,     // /20
      mouthfeel: 4.5,   // /5
      overall: 7.5,     // /10
    },
    judgeSummary: 'Summary of what the judges wrote on the BJCP scoresheets.',
    nextIterationPlan: 'What you plan to tweak on the next batch.',
    postSlug: 'your-competition-post-without-md', // Optional
    recipeSlug: 'your-recipe-post-without-md',    // Optional
    hidden: false,                                // Set true to hide until ready
    publishAfter: '2026-11-15',                   // Optional YYYY-MM-DD date
  },
```
