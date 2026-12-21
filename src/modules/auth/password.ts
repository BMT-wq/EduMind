import bcrypt from "bcryptjs";

// Sprint 1 uses bcryptjs (pure JS) instead of @node-rs/argon2 to avoid native
// prebuild issues on Windows; swap to Argon2id in production (A-05/TC-16 allows either).
const ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
