import { Redis } from "@upstash/redis";

let client: Redis | null = null;

/** The shared upload counter, or null when it is not set up, as on your own computer. */
export function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  client ??= new Redis({
    url,
    token,
    retry: false, // a repeated INCR would count one upload twice
    signal: () => AbortSignal.timeout(5000),
    enableTelemetry: false,
  });
  return client;
}
