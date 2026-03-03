# Export Telegram Channel History (Last 7 Days)

One-time Node.js utility to export posts from a Telegram channel (default: `@cherkashindev`) for the last `7x24h`, including media downloads and engagement fields.

## What it exports

- Original channel posts only (no forwarded posts).
- Latest edited version of each post.
- JSON with:
  - `id`, `date`, `editDate`
  - `text`
  - `views`, `forwards`, `reactions`
  - media file references
- Media files downloaded to a local `media/` folder.

## Requirements

- Node.js 18+
- Telegram credentials:
  - `TG_API_ID`
  - `TG_API_HASH`
  - `TG_STRING_SESSION`

## Setup

```bash
npm install
```

Create `.env` (or set shell env vars):

```bash
TG_API_ID=123456
TG_API_HASH=your_api_hash
TG_STRING_SESSION=your_string_session
```

### How to obtain `TG_STRING_SESSION` once

Run:

```bash
npm run generate-session
```

The command asks for phone number, OTP, and 2FA password (if enabled), then prints the session string.

Store that value in:

- local `.env` as `TG_STRING_SESSION=...`
- GitHub repository secret `TG_STRING_SESSION`

The exporter itself never performs interactive authentication.

## Run

Last 7 days (default):

```bash
npm run export
```

Full channel history:

```bash
npm run export:all
```

Convert first export folder to Astro markdown:

```bash
npm run convert:markdown
```

Optional env vars:

```bash
TG_CHANNEL=@cherkashindev
EXPORT_DAYS=7
EXPORT_OUTPUT_DIR=exports
```

Optional CLI overrides:

```bash
node src/export-channel-posts.js --channel @cherkashindev --days 7 --output ./exports
node src/export-channel-posts.js --all --channel @cherkashindev --output ./exports
```

Authentication is non-interactive in all environments. If `TG_STRING_SESSION` is missing or invalid, the script exits with an error.
In `--all` mode, `--days` is ignored and `meta.cutoff` in `posts.json` is `null`.

## Output

A timestamped export directory:

```text
exports/@cherkashindev-YYYYMMDDTHHMMSSZ/
  posts.json
  media/
```

The file `exports/latest-run.txt` points to the latest changed export folder.
Both `export` and `export:all` use the same pointer file, so runs can overwrite each other's latest pointer.

## Convert to Astro Markdown

Command:

```bash
npm run convert:markdown
```

Behavior:

- Reads the first export directory in `exports/` (lexicographic order).
- Uses `<selected-export-folder>/posts.json` and `<selected-export-folder>/media`.
- Writes markdown files to `<selected-export-folder>/markdown`.
- Merges Telegram posts that share the same `groupedId`.
- Uses canonical file name `<smallest_message_id>.md` for grouped posts.
- Skips `.bin` media files.
- Stores image/video links together in one frontmatter field: `media` (max 10 links).

Frontmatter fields per markdown file:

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
- `media`

Posts with no text and no valid media are skipped (no empty markdown files are generated).

## GitHub Actions

Workflow file: `.github/workflows/export-telegram-history.yml`

Required repository secrets:

- `TG_API_ID`
- `TG_API_HASH`
- `TG_STRING_SESSION`

Run flow:

- Trigger manually via `workflow_dispatch`.
- The workflow runs exporter.
- If `exports/` changed, it commits to the current branch.
- If nothing changed versus previous export, it skips commit.

## Security

- Treat `TG_API_HASH` and `TG_STRING_SESSION` as secrets.
- Never commit them to git.
- Rotate `TG_STRING_SESSION` if leaked or invalidated.
