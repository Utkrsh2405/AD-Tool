import IORedis from "ioredis";
import { env } from "./env";

const g = globalThis as unknown as { redis?: IORedis };

/** Shared connection. maxRetriesPerRequest must be null for BullMQ. */
export function redis(): IORedis {
  return (g.redis ??= new IORedis(env().REDIS_URL, { maxRetriesPerRequest: null }));
}
