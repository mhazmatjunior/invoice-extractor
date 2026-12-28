import { createHash } from "node:crypto";
import { UserError } from "./user-error";

const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

function redis() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

const isOnline = () => Boolean(process.env.VERCEL) || process.env.PUBLIC_DEMO === "1";

/** Online, uploads need a key and a shared counter. Without a counter there is no limit, so they stay off. */
export function uploadsEnabled(): boolean {
  return Boolean(process.env.LLM_API_KEY) && (!isOnline() || redis() !== null);
}

export async function countUpload(ip: string): Promise<void> {
  if (!uploadsEnabled()) throw new UserError("Uploads are off in this demo. Open one of the samples.", 503);
  const store = redis();
  if (!store) return; // your own computer

  const day = new Date().toISOString().slice(0, 10);
  const visitor = createHash("sha256").update(`${store.token}:${ip}`).digest("hex").slice(0, 24);
  const visitorKey = `uploads:${day}:${visitor}`;
  const dayKey = `uploads:${day}:all`;

  const run = async (commands: (string | number)[][]) => {
    const response = await fetch(`${store.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${store.token}` },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`Redis answered ${response.status}`);
    return (await response.json()) as { result: number }[];
  };

  let mine: number, everyone: number;
  try {
    // The visitor is counted first, so one person who is over the limit can't use up everyone's.
    mine = (await run([["INCR", visitorKey], ["EXPIRE", visitorKey, 90_000]]))[0].result;
    if (mine > limit("UPLOADS_PER_VISITOR_PER_DAY", 5)) {
      throw new UserError("You have used today’s uploads. The samples still work.", 429);
    }
    everyone = (await run([["INCR", dayKey], ["EXPIRE", dayKey, 90_000]]))[0].result;
  } catch (error) {
    if (error instanceof UserError) throw error;
    console.error("Upload counter failed", error);
    throw new UserError("Uploads are not available right now. The samples still work.", 503);
  }
  if (everyone > limit("UPLOADS_PER_DAY", 40)) {
    throw new UserError("This demo has reached today’s upload limit. The samples still work.", 429);
  }
}
