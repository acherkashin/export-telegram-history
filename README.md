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
- Telegram `api_id` and `api_hash` from [my.telegram.org](https://my.telegram.org)

## Setup

```bash
npm install
```

Set environment variables:

```bash
export TG_API_ID=123456
export TG_API_HASH=your_api_hash
```

## Run

Default run (channel `@cherkashindev`, last 7 days):

```bash
npm run export
```

Options:

```bash
node src/export-channel-posts.js --channel @cherkashindev --days 7 --output ./exports
```

On first run, the script will ask for phone, OTP code, and 2FA password (if enabled). It stores a reusable session in:

```text
.telegram-session
```

## Output

A timestamped export directory:

```text
exports/@cherkashindev-YYYYMMDDTHHMMSSZ/
  posts.json
  media/
```
