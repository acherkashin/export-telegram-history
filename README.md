# Telegram to Astro Blog Pipeline

This project contains scripts to:

- export posts from a Telegram channel
- convert exported posts to Markdown
- sync Markdown and media into an Astro blog
- automate weekly updates with GitHub Actions

---

## Prerequisites

- Node.js 18+
- Telegram API credentials:
  - `TG_API_ID`
  - `TG_API_HASH`
  - `TG_STRING_SESSION`
- Optional:
  - `TG_CHANNEL` (default: `@cherkashindev`)

Create `.env`:

```bash
TG_API_ID=123456
TG_API_HASH=your_api_hash
TG_STRING_SESSION=your_string_session
TG_CHANNEL=@cherkashindev
```

---

## Commands Reference (all scripts from package.json)

### Legacy/local commands (from `src/`)

- `npm run export`
  - Runs `src/export-channel-posts.js`
  - Exports last 7 days to `exports/`

- `npm run export:all`
  - Runs `src/export-channel-posts.js --all`
  - Exports full history to `exports/`

- `npm run generate-session`
  - Runs `src/generate-session.js`
  - Interactive login helper; prints `TG_STRING_SESSION`

- `npm run convert:markdown`
  - Runs `src/convert-export-to-markdown.js`
  - Converts `exports/posts.json` to `exports/markdown/*.md`

### Astro integration commands (from `scripts/telegram/`)

- `npm run telegram:session`
  - Runs `scripts/telegram/generate-session.js`
  - Interactive helper to generate `TG_STRING_SESSION`

- `npm run telegram:export:all`
  - Runs full export into `.telegram-export/`
  - Output: `.telegram-export/posts.json`, `.telegram-export/media/*`

- `npm run telegram:export:week`
  - Runs 7-day export into `.telegram-export/`
  - Output: `.telegram-export/posts.json`, `.telegram-export/media/*`

- `npm run telegram:convert`
  - Converts `.telegram-export/posts.json` into `.telegram-export/markdown/*.md`
  - Merges grouped posts by `groupedId`
  - Ignores `.bin` files
  - Uses one frontmatter `media` field for images and videos

- `npm run telegram:sync:bootstrap`
  - Full mirror sync to Astro:
  - Markdown -> `src/pages/posts/*.md` (replace all existing `.md` files there)
  - Media -> `public/telegram-media/*` (replace entire folder)

- `npm run telegram:sync:week`
  - Weekly sync to Astro:
  - Removes existing posts in `src/pages/posts` where `publishDate` is within last 7 days
  - Copies weekly markdown posts over
  - Copies weekly media files over (overwrite by filename)
  - Does not globally delete old media

- `npm run telegram:pipeline:bootstrap`
  - Full one-time local pipeline:
  - export all -> convert -> bootstrap sync

- `npm run telegram:pipeline:week`
  - Weekly pipeline:
  - export week -> convert -> weekly sync

---

## Step-by-step: Integrate into an existing Astro blog

Use these steps in your Astro repository root.

### 1) Install dependency

```bash
npm install -D telegram
```

### 2) Create required folders

```bash
mkdir -p scripts/telegram
mkdir -p src/pages/posts
mkdir -p public/telegram-media
mkdir -p .github/workflows
```

### 3) Copy pipeline scripts into your Astro repo

Copy these files from this repository:

- `scripts/telegram/export-channel-posts.js`
- `scripts/telegram/convert-export-to-markdown.js`
- `scripts/telegram/sync-to-astro.js`
- `scripts/telegram/generate-session.js`

### 4) Add npm scripts to your Astro `package.json`

Paste into `"scripts"`:

```json
{
  "telegram:session": "node scripts/telegram/generate-session.js",
  "telegram:export:all": "node scripts/telegram/export-channel-posts.js --all --output .telegram-export",
  "telegram:export:week": "node scripts/telegram/export-channel-posts.js --days 7 --output .telegram-export",
  "telegram:convert": "node scripts/telegram/convert-export-to-markdown.js --input .telegram-export",
  "telegram:sync:bootstrap": "node scripts/telegram/sync-to-astro.js --mode bootstrap",
  "telegram:sync:week": "node scripts/telegram/sync-to-astro.js --mode week --days 7",
  "telegram:pipeline:bootstrap": "npm run telegram:export:all && npm run telegram:convert && npm run telegram:sync:bootstrap",
  "telegram:pipeline:week": "npm run telegram:export:week && npm run telegram:convert && npm run telegram:sync:week"
}
```

### 5) Update `.gitignore` in your Astro repo

Add:

```gitignore
.telegram-export/
```

### 6) Add environment variables

Create/update `.env`:

```bash
TG_API_ID=123456
TG_API_HASH=your_api_hash
TG_STRING_SESSION=your_string_session
TG_CHANNEL=@cherkashindev
```

If you do not have `TG_STRING_SESSION` yet:

```bash
npm run telegram:session
```

### 7) Run one-time bootstrap locally (full history)

Run locally only (can be long):

```bash
npm run telegram:pipeline:bootstrap
```

This fills:

- `src/pages/posts`
- `public/telegram-media`

### 8) Add weekly GitHub Actions workflow

Create `.github/workflows/telegram-weekly.yml`:

```yaml
name: Telegram Weekly Sync

on:
  workflow_dispatch:
  schedule:
    - cron: "0 3 * * *"

permissions:
  contents: write

jobs:
  weekly:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Run telegram weekly pipeline
        env:
          TG_API_ID: ${{ secrets.TG_API_ID }}
          TG_API_HASH: ${{ secrets.TG_API_HASH }}
          TG_STRING_SESSION: ${{ secrets.TG_STRING_SESSION }}
          TG_CHANNEL: ${{ secrets.TG_CHANNEL }}
        run: npm run telegram:pipeline:week

      - name: Detect Astro content changes
        id: changes
        run: |
          if [[ -n "$(git status --porcelain -- src/pages/posts public/telegram-media)" ]]; then
            echo "changed=true" >> "$GITHUB_OUTPUT"
          else
            echo "changed=false" >> "$GITHUB_OUTPUT"
          fi

      - name: Commit and push
        if: steps.changes.outputs.changed == 'true'
        env:
          BRANCH_NAME: ${{ github.ref_name }}
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add src/pages/posts public/telegram-media
          git commit -m "chore(telegram): weekly sync $(date -u +%Y-%m-%dT%H:%M:%SZ) [skip ci]"
          git push origin "HEAD:${BRANCH_NAME}"

      - name: No changes
        if: steps.changes.outputs.changed != 'true'
        run: echo "No Telegram sync changes detected."
```

### 9) Configure GitHub repository secrets

Add secrets:

- `TG_API_ID`
- `TG_API_HASH`
- `TG_STRING_SESSION`
- Optional: `TG_CHANNEL`

### 10) Trigger weekly job

- Run manually once from GitHub Actions to verify
- Keep schedule enabled for automatic weekly updates

---

## Output format details

Generated post files:

- path: `src/pages/posts/<telegramId>.md`
- one markdown per logical post (grouped posts are merged by `groupedId`)
- empty posts (no text + no valid media) are skipped

Frontmatter fields:

- `title`
- `publishDate`
- `updatedDate`
- `telegramId`
- `telegramMessageIds`
- `telegramGroupedId`
- `channel`
- `views`
- `forwards`
- `reactions`
- `media` (images + videos, max 10 links)

Media URLs are written as:

```text
/telegram-media/<filename>
```

---

## Recommended operating model

- Run `telegram:pipeline:bootstrap` once locally.
- After that, use only weekly automation (`telegram:pipeline:week` in GitHub Actions).

This keeps old posts intact and continuously refreshes recent posts for edits and updated reactions.

---

## Security

- Treat `TG_API_HASH` and `TG_STRING_SESSION` as sensitive credentials.
- Never commit them to git.
- Rotate `TG_STRING_SESSION` if leaked or invalidated.
