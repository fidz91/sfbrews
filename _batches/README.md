# Brewfather Batch Exports (`_batches/`)

Drop your exported **Brewfather Batch JSON** files into this folder, then run:

```bash
npm run import:batches
```

## How It Works

1. In Brewfather, open a **Batch** → **Export** → **JSON** and save the `.json` file into `_batches/`.
2. Run `npm run import:batches` to generate a new draft Markdown post in `src/content/posts/` for each new batch.
3. Newly created posts start with `hidden: true` so they stay off the live site until you add your narrative, tasting notes, and photos (drop a photo in `_images/<slug>.jpg` to set the hero image automatically), then flip `hidden: false`.

## Useful Flags

| Command | Behavior |
| :--- | :--- |
| `npm run import:batches` | Generates `.md` drafts for new batches; skips any post that already exists. |
| `npm run import:batches -- --update` | Also refreshes the `recipe:` frontmatter specs (and Target vs. Actual table) on existing matching posts while keeping your title, visibility, images, and Markdown narrative intact. |
| `npm run import:batches -- --dry-run` | Previews what would be created or updated without writing any files. |

> **Privacy note:** `_batches/*.json` files are listed in `.gitignore` so raw Brewfather exports stay local to your machine while your generated Markdown posts are committed and published.
