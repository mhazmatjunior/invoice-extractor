import "dotenv/config";
import { getRedis } from "../lib/redis";

async function main() {
  const redis = getRedis();
  if (!redis) throw new Error("UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing from .env.");
  // Writes on purpose: the read-only token would pass a simple ping but fail in the app.
  await redis.pipeline().incr("connection-check").expire("connection-check", 60).exec();
  console.log("Redis is connected and can save counts.");
}

main().catch((error: Error) => {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
});
