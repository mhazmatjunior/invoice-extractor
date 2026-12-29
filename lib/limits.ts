import { createHash } from "node:crypto";
import { getRedis } from "./redis";
import { UserError } from "./user-error";

const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const isOnline = () => Boolean(process.env.VERCEL) || process.env.PUBLIC_DEMO === "1";

/** Online, uploads need a key and a shared counter. Without a counter there is no limit, so they stay off. */
export function uploadsEnabled(): boolean {
  return Boolean(process.env.LLM_API_KEY) && (!isOnline() || getRedis() !== null);
}

export async function countUpload(ip: string): Promise<void> {
  if (!uploadsEnabled()) throw new UserError("Uploads are off in this demo. Open one of the samples.", 503);
  const redis = getRedis();
  if (!redis) return; // your own computer

  const day = new Date().toISOString().slice(0, 10);
  const visitor = createHash("sha256").update(`${process.env.UPSTASH_REDIS_REST_TOKEN}:${ip}`).digest("hex").slice(0, 24);
  const visitorKey = `uploads:${day}:${visitor}`;
  const dayKey = `uploads:${day}:all`;

  const count = async (key: string): Promise<number> => {
    const [total] = await redis.pipeline().incr(key).expire(key, 90_000).exec<[number, number]>();
    if (!Number.isInteger(total)) throw new Error("Redis did not return a count");
    return total;
  };

  let mine: number, everyone: number;
  try {
    // The visitor is counted first, so one person who is over the limit can't use up everyone's.
    mine = await count(visitorKey);
    if (mine > limit("UPLOADS_PER_VISITOR_PER_DAY", 5)) {
      throw new UserError("You have used today’s uploads. The samples still work.", 429);
    }
    everyone = await count(dayKey);
  } catch (error) {
    if (error instanceof UserError) throw error;
    console.error("Upload counter failed", error);
    throw new UserError("Uploads are not available right now. The samples still work.", 503);
  }
  if (everyone > limit("UPLOADS_PER_DAY", 40)) {
    throw new UserError("This demo has reached today’s upload limit. The samples still work.", 429);
  }
}
