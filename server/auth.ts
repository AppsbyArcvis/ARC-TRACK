import crypto from "node:crypto";

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEYLEN = 32;

/**
 * Unified PBKDF2-SHA256 hashing (`pbkdf2$<hex>`) that matches WebCrypto PBKDF2 in the browser
 * byte-for-byte, ensuring backups are 100% portable between Node server and IndexedDB device mode.
 */
export function hashSecret(secret: string, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, "sha256").toString("hex");
  return { hash: `pbkdf2$${derived}`, salt };
}

export function verifySecret(secret: string, expectedHash: string, salt: string): boolean {
  if (!expectedHash || !salt) return false;
  try {
    if (expectedHash.startsWith("pbkdf2$")) {
      const actual = crypto.pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, "sha256");
      const expected = Buffer.from(expectedHash.slice(7), "hex");
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }
    if (expectedHash.startsWith("sha256$") || expectedHash.length === 64) {
      const hex = expectedHash.startsWith("sha256$") ? expectedHash.slice(7) : expectedHash;
      const actual = crypto.createHash("sha256").update(`${salt}:${secret}`).digest();
      const expected = Buffer.from(hex, "hex");
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }
    // Legacy ARC-CORE / ARC-VISION unprefixed 128-hex scrypt hashes
    const actual = crypto.scryptSync(secret, salt, 64);
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function generateBadgeSecret(): string {
  return crypto.randomBytes(6).toString("hex").toUpperCase();
}
