# SFBrews

Small-batch homebrewery journal, recipe library, split-batch experiment log, and BJCP competition ledger built with [Astro](https://astro.build/).

---

## Quick Start: Adding Recipes & Blog Posts

Starter copy-paste templates live in the [`_templates/`](./_templates/) folder (Astro ignores `_templates/` during builds so blank templates won't appear on your live site):

| Template File | Use For | Category Tag |
| :--- | :--- | :--- |
| [`_templates/recipe-template.md`](./_templates/recipe-template.md) | Full Beer Recipes (auto-renders grist, hops, mash, water & SRM color) | `category: "recipe"` |
| [`_templates/brewday-template.md`](./_templates/brewday-template.md) | Grain-to-Glass Brew Day Logs (timeline + target vs. actual numbers) | `category: "brewday"` |
| [`_templates/experiment-template.md`](./_templates/experiment-template.md) | Split-Batch Experiments & Triangle Tests | `category: "experiment"` |
| [`_templates/competition-template.md`](./_templates/competition-template.md) | BJCP Competition Reports & Scoresheet Breakdowns | `category: "competition"` |
| [`_templates/blog-news-template.md`](./_templates/blog-news-template.md) | General Blog Posts, Gear Upgrades & Brewhouse News | `category: "news"` |
| [`_templates/data-snippets.md`](./_templates/data-snippets.md) | Copy-paste snippets for the Homepage Taplist & Competition Ledger | — |

### Importing Recipes from Brewfather
1. In Brewfather, open a **Batch** → **Export** → **JSON** and save the `.json` file into **`_batches/`** (raw `.json` files are gitignored so they stay local).
2. Run **`npm run import:batches`** to create a new draft post (`hidden: true`) in `src/content/posts/` with your grist, hops, mash, yeast, water profile, and Target vs. Actual table pre-filled.
3. Add your narrative and drop a hero photo into `_images/<slug>.jpg`, then flip `hidden: false` when ready to publish.
4. To refresh recipe specs on an already-imported post later (without overwriting your narrative), run **`npm run import:batches -- --update`**.

### How to Publish a New Post Manually
1. Copy the template you want from `_templates/` into **`src/content/posts/`**.
2. Rename the file using lowercase words and hyphens (e.g. `src/content/posts/winter-baltic-porter-recipe.md`). The filename becomes the page URL.
3. Fill in the top settings block (between the `---` lines) and write your post below in Markdown.
4. Commit and push to `main`—GitHub Actions will automatically build and deploy the updated site.

---

## Updating Other Pages & Images

- **Changing Website Images (Private Folder or URL):**
  - **Upload to the private [`_images/`](./_images/) folder:** Drop any `.jpg`, `.png`, `.webp`, `.avif`, or `.gif` into `_images/`.
    - Name a file `_images/hero.jpg` to automatically replace the homepage hero banner.
    - Name a file after a post slug (e.g. `_images/dark-rye-saison.jpg`) to automatically use it as that post's hero image.
    - Or reference any file in `_images/` by filename in a post's frontmatter (`heroImage: "my-brew.jpg"`) or inside the Markdown body (`![Mash](my-brew.jpg)`).
  - **Central Image Config ([`src/data/images.ts`](./src/data/images.ts)):** Swap the homepage hero banner, category fallbacks, or per-post images in one place using either a filename from `_images/` or any `https://...` URL.
- **Homepage Live Taplist & Fermenters:** Edit [`src/data/taplist.ts`](./src/data/taplist.ts)
- **Competition Ledger & Medal Tally:** Edit [`src/data/competitions.ts`](./src/data/competitions.ts)
- **About & Equipment Page:** Edit [`src/pages/about.astro`](./src/pages/about.astro)

---

## Local Development Commands

| Command | Action |
| :--- | :--- |
| `npm run import:batches` | Imports new Brewfather Batch JSON exports from `_batches/` as draft posts (add `-- --update` to refresh existing specs) |
| `npm run dev` | Starts local preview server at `http://localhost:4321/sfbrews` |
| `npm run build` | Builds the production site to `./dist/` (and validates all recipe/post schemas) |
| `npm run preview` | Previews the production build locally |
