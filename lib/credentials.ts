import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type KeyRing = {
  currentVersion: string;
  currentKey: Buffer;
  keys: Map<string, Buffer>;
};

function getKeyRing(): KeyRing {
  const serializedKeys = process.env.APP_ENCRYPTION_KEYS;
  const currentVersion = process.env.APP_ENCRYPTION_KEY_VERSION;

  if (!serializedKeys || !currentVersion) {
    throw new Error(
      "APP_ENCRYPTION_KEYS and APP_ENCRYPTION_KEY_VERSION must be configured.",
    );
  }

  let parsedKeys: unknown;
  try {
    parsedKeys = JSON.parse(serializedKeys);
  } catch {
    throw new Error("APP_ENCRYPTION_KEYS must be a JSON object.");
  }

  if (
    typeof parsedKeys !== "object" ||
    parsedKeys === null ||
    Array.isArray(parsedKeys)
  ) {
    throw new Error("APP_ENCRYPTION_KEYS must be a JSON object.");
  }

  const keys = new Map<string, Buffer>();
  for (const [version, encodedKey] of Object.entries(parsedKeys)) {
    if (typeof encodedKey !== "string") {
      throw new Error(`Encryption key ${version} must be a string.`);
    }

    const key = /^[\da-f]{64}$/i.test(encodedKey)
      ? Buffer.from(encodedKey, "hex")
      : Buffer.from(encodedKey, "base64");
    if (key.length !== 32) {
      throw new Error(`Encryption key ${version} must decode to 32 bytes.`);
    }
    keys.set(version, key);
  }

  const currentKey = keys.get(currentVersion);
  if (!currentKey) {
    throw new Error("APP_ENCRYPTION_KEY_VERSION is not present in the key ring.");
  }

  return { currentVersion, currentKey, keys };
}

export function encryptCredential(plaintext: string) {
  const { currentVersion, currentKey } = getKeyRing();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", currentKey, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: [
      "v1",
      currentVersion,
      iv.toString("base64url"),
      tag.toString("base64url"),
      ciphertext.toString("base64url"),
    ].join("."),
    keyVersion: currentVersion,
  };
}

export function decryptCredential(envelope: string): string {
  const [format, keyVersion, ivEncoded, tagEncoded, ciphertextEncoded, ...extra] =
    envelope.split(".");
  if (
    format !== "v1" ||
    !keyVersion ||
    !ivEncoded ||
    !tagEncoded ||
    !ciphertextEncoded ||
    extra.length > 0
  ) {
    throw new Error("Stored credential has an invalid encrypted envelope.");
  }

  const { keys } = getKeyRing();
  const key = keys.get(keyVersion);
  if (!key) throw new Error(`Encryption key ${keyVersion} is unavailable.`);

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivEncoded, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagEncoded, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextEncoded, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
