import { PrismaClient } from "@prisma/client";
import { db as sharedDb } from "../db";

/**
 * Same client as the rest of the app, except when a long-running dev server still holds a Prisma client that was
 * generated before the Ad Studio models existed. Then we fall back to our own fresh client so the studio keeps working.
 */
const g = globalThis as unknown as { metaStudioPrisma?: PrismaClient };
export const db: PrismaClient = typeof (sharedDb as unknown as { audienceDef?: { count?: unknown } }).audienceDef?.count === "function" ? sharedDb : (g.metaStudioPrisma ??= new PrismaClient());
