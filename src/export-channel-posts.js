import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { FloodWaitError } from "telegram/errors/index.js";

const DEFAULT_CHANNEL = "@cherkashindev";
const DEFAULT_DAYS = 7;
const DEFAULT_OUTPUT_ROOT = path.resolve(process.cwd(), "exports");
const SESSION_FILE = path.resolve(process.cwd(), ".telegram-session");
const ENV_FILE = path.resolve(process.cwd(), ".env");

function parseArgs(argv) {
  const args = {
    channel: DEFAULT_CHANNEL,
    days: DEFAULT_DAYS,
    outputRoot: DEFAULT_OUTPUT_ROOT,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];

    if (key === "--channel" && value) {
      args.channel = value;
      i += 1;
    } else if (key === "--days" && value) {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid value for --days: ${value}`);
      }
      args.days = parsed;
      i += 1;
    } else if (key === "--output" && value) {
      args.outputRoot = path.resolve(process.cwd(), value);
      i += 1;
    }
  }

  return args;
}

function getRequiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

async function loadDotEnv() {
  try {
    const raw = await fs.readFile(ENV_FILE, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const normalized = trimmed.startsWith("export ")
        ? trimmed.slice("export ".length)
        : trimmed;
      const idx = normalized.indexOf("=");
      if (idx <= 0) continue;

      const key = normalized.slice(0, idx).trim();
      const value = normalized.slice(idx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value.replace(/^['"]|['"]$/g, "");
      }
    }
  } catch {
    // .env is optional.
  }
}

async function prompt(question) {
  const rl = readline.createInterface({ input, output });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function loadSession() {
  try {
    return (await fs.readFile(SESSION_FILE, "utf8")).trim();
  } catch {
    return "";
  }
}

async function saveSession(session) {
  await fs.writeFile(SESSION_FILE, session, "utf8");
}

function escapeFilename(name) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_");
}

function mimeToExt(mimeType) {
  if (!mimeType) return "";
  const map = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "application/pdf": ".pdf",
    "application/zip": ".zip",
  };
  return map[mimeType] ?? "";
}

function extractFileNameFromDocument(document) {
  if (!document || !Array.isArray(document.attributes)) return "";
  for (const attr of document.attributes) {
    if (attr instanceof Api.DocumentAttributeFilename && attr.fileName) {
      return escapeFilename(attr.fileName);
    }
  }
  return "";
}

function inferMediaInfo(message, index) {
  const base = `msg-${message.id}-${index}`;
  const media = message.media;
  if (!media) {
    return null;
  }

  if (media instanceof Api.MessageMediaPhoto) {
    return {
      type: "photo",
      fileName: `${base}.jpg`,
      mimeType: "image/jpeg",
    };
  }

  if (media instanceof Api.MessageMediaDocument) {
    const doc = media.document;
    const explicitName = extractFileNameFromDocument(doc);
    if (explicitName) {
      return {
        type: "document",
        fileName: explicitName,
        mimeType: doc?.mimeType ?? null,
      };
    }

    const ext = mimeToExt(doc?.mimeType) || ".bin";
    return {
      type: "document",
      fileName: `${base}${ext}`,
      mimeType: doc?.mimeType ?? null,
    };
  }

  return {
    type: "unsupported",
    fileName: `${base}.bin`,
    mimeType: null,
  };
}

function parseReactions(reactionsObj) {
  if (!reactionsObj?.results) return [];
  return reactionsObj.results.map((item) => {
    let reaction = "unknown";
    if (item.reaction instanceof Api.ReactionEmoji) {
      reaction = item.reaction.emoticon;
    } else if (item.reaction instanceof Api.ReactionCustomEmoji) {
      reaction = `custom:${item.reaction.documentId.toString()}`;
    }
    return {
      reaction,
      count: item.count ?? 0,
      chosenOrder: item.chosenOrder ?? null,
    };
  });
}

async function withFloodWaitRetry(fn, retries = 3) {
  let attempt = 0;
  while (attempt <= retries) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof FloodWaitError && attempt < retries) {
        const waitMs = (error.seconds + 1) * 1000;
        console.warn(`Flood wait: sleeping ${error.seconds}s...`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        attempt += 1;
        continue;
      }
      throw error;
    }
  }
  throw new Error("Unexpected retry loop termination.");
}

async function downloadMessageMedia(client, message, mediaDir) {
  const info = inferMediaInfo(message, 1);
  if (!info) return [];

  const absolutePath = path.join(mediaDir, info.fileName);
  const result = await withFloodWaitRetry(() => client.downloadMedia(message, {}));
  if (!result) return [];

  if (Buffer.isBuffer(result)) {
    await fs.writeFile(absolutePath, result);
  } else if (typeof result === "string") {
    try {
      await fs.rename(result, absolutePath);
    } catch {
      await fs.copyFile(result, absolutePath);
    }
  } else {
    return [];
  }

  return [
    {
      type: info.type,
      fileName: path.basename(absolutePath),
      path: absolutePath,
      mimeType: info.mimeType,
    },
  ];
}

function formatTimestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return [
    date.getUTCFullYear(),
    p(date.getUTCMonth() + 1),
    p(date.getUTCDate()),
    "T",
    p(date.getUTCHours()),
    p(date.getUTCMinutes()),
    p(date.getUTCSeconds()),
    "Z",
  ].join("");
}

async function main() {
  await loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  const apiId = Number(getRequiredEnv("TG_API_ID"));
  const apiHash = getRequiredEnv("TG_API_HASH");
  if (!Number.isFinite(apiId)) {
    throw new Error("TG_API_ID must be a number.");
  }

  const nowMs = Date.now();
  const cutoffMs = nowMs - args.days * 24 * 60 * 60 * 1000;
  const runTag = formatTimestamp(new Date(nowMs));
  const runDir = path.join(args.outputRoot, `${escapeFilename(args.channel)}-${runTag}`);
  const mediaDir = path.join(runDir, "media");

  await fs.mkdir(mediaDir, { recursive: true });

  const existingSession = await loadSession();
  const session = new StringSession(existingSession);
  const client = new TelegramClient(session, apiId, apiHash, {
    connectionRetries: 5,
  });

  console.log("Connecting to Telegram...");
  await client.start({
    phoneNumber: async () => prompt("Phone number (international format): "),
    password: async () => prompt("2FA password (if enabled): "),
    phoneCode: async () => prompt("Code from Telegram: "),
    onError: (err) => console.error("Auth error:", err?.message ?? err),
  });

  const serializedSession = client.session.save();
  await saveSession(serializedSession);
  console.log(`Session saved to ${SESSION_FILE}`);

  console.log(`Loading channel ${args.channel}...`);
  const entity = await client.getEntity(args.channel);

  const posts = [];
  let scanned = 0;
  let withinRangeCount = 0;

  for await (const message of client.iterMessages(entity, { reverse: false })) {
    scanned += 1;
    if (!message?.date) continue;

    const dateMs = message.date.getTime();
    if (dateMs < cutoffMs) {
      break;
    }

    withinRangeCount += 1;
    if (message.fwdFrom) continue;
    if (!message.post) continue;

    const mediaFiles = await downloadMessageMedia(client, message, mediaDir);
    const text = message.message ?? "";
    const reactions = parseReactions(message.reactions);

    posts.push({
      id: message.id,
      date: message.date.toISOString(),
      editDate: message.editDate ? message.editDate.toISOString() : null,
      text,
      views: message.views ?? null,
      forwards: message.forwards ?? null,
      reactions,
      media: mediaFiles,
      groupedId: message.groupedId ? message.groupedId.toString() : null,
      postAuthor: message.postAuthor ?? null,
    });

    if (posts.length % 25 === 0) {
      console.log(`Collected ${posts.length} posts so far...`);
    }
  }

  const exportPayload = {
    meta: {
      channel: args.channel,
      exportedAt: new Date(nowMs).toISOString(),
      windowHours: args.days * 24,
      cutoff: new Date(cutoffMs).toISOString(),
      scannedMessages: scanned,
      inWindowMessages: withinRangeCount,
      exportedPosts: posts.length,
    },
    posts,
  };

  const jsonPath = path.join(runDir, "posts.json");
  await fs.writeFile(jsonPath, JSON.stringify(exportPayload, null, 2), "utf8");

  await client.disconnect();

  console.log("Export complete.");
  console.log(`JSON: ${jsonPath}`);
  console.log(`Media dir: ${mediaDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
