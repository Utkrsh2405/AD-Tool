import { env } from "@/server/env";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM envelope: "v<keyId>:<iv b64>:<tag b64>:<ciphertext b64>"
 * Keys come from ENCRYPTION_KEY_V<keyId> (32 random bytes, base64). Add V2 and bump
 * ENCRYPTION_ACTIVE_KEY_ID to rotate; old ciphertexts keep decrypting with their own key.
 */
function keyFor(id: number): Buffer {
  const raw = process.env[`ENCRYPTION_KEY_V${id}`];
  if (!raw) throw new Error(`ENCRYPTION_KEY_V${id} is not set`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`ENCRYPTION_KEY_V${id} must be 32 bytes (base64)`);
  return key;
}

export function activeKeyId(): number {
  return Number(process.env.ENCRYPTION_ACTIVE_KEY_ID ?? 1);
}

export function encrypt(plaintext: string, keyId = activeKeyId()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(keyId), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v${keyId}:${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

export function decrypt(payload: string): string {
  const [v, iv, tag, ct] = payload.split(":");
  if (!v?.startsWith("v") || !iv || !tag || !ct) throw new Error("Malformed ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(Number(v.slice(1))), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}

/** Stable salted hash for PII (email/phone). Never reversible. */
export function hashPii(value: string | null | undefined): string | null {
  if (!value) return null;
  const salt = env().PII_HASH_SALT || "dev-salt"; // dev-only fallback; env() enforces a real salt in production
  return createHash("sha256").update(salt + value.trim().toLowerCase()).digest("hex");
}
