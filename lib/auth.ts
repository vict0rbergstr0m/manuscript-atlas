import { createHmac, randomBytes, scrypt, timingSafeEqual, type BinaryLike } from "node:crypto";

/** Login is on only when a password hash is set; without one (local development) nothing changes. */
export const sessionCookie = "atlas_session";
export const sessionDays = 30;
const hashParameters = { N: 65536, r: 8, p: 1 };
const maxMemory = 256 * 1024 * 1024;

export class AuthConfigError extends Error {}

export type LoginConfig = { enabled: false } | { enabled: true; hash: string; secret: string };

export function loginConfig(env: Record<string, string | undefined> = process.env): LoginConfig {
  const hash = env.ATLAS_PASSWORD_HASH?.trim();
  if (!hash) {
    // On the server (storage in the bucket) the login is what keeps the book private, so it may not be off.
    if (env.ATLAS_STORAGE?.trim() === "s3") throw new AuthConfigError("ATLAS_STORAGE=s3 needs a login: set ATLAS_PASSWORD_HASH and ATLAS_SESSION_SECRET.");
    return { enabled: false };
  }
  const secret = env.ATLAS_SESSION_SECRET ?? "";
  if (secret.length < 32) {
    throw new AuthConfigError("ATLAS_PASSWORD_HASH is set, so ATLAS_SESSION_SECRET must be set to at least 32 characters.");
  }
  return { enabled: true, hash, secret };
}

function derive(password: string, salt: BinaryLike, { N, r, p }: typeof hashParameters, length: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, length, { N, r, p, maxmem: maxMemory }, (error, key) => error ? reject(error) : resolve(key));
  });
}

/** `scrypt$N$r$p$salt$hash`, with the salt and hash in base64. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, hashParameters, 32);
  const { N, r, p } = hashParameters;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, N, r, p, salt, hash] = stored.split("$");
  const parameters = { N: Number(N), r: Number(r), p: Number(p) };
  if (scheme !== "scrypt" || !salt || !hash || !Object.values(parameters).every(Number.isInteger)
    || parameters.N < 2 || parameters.N > 1 << 20 || parameters.r > 32 || parameters.p > 16) return false;
  const expected = Buffer.from(hash, "base64");
  if (!expected.length) return false;
  try {
    const key = await derive(password, Buffer.from(salt, "base64"), parameters, expected.length);
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

function signature(secret: string, body: string) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

/** `base64url(json {iat, exp in seconds}).hmac`. */
export function signSession(secret: string, now = Date.now()) {
  const issued = Math.floor(now / 1000);
  const body = Buffer.from(JSON.stringify({ iat: issued, exp: issued + sessionDays * 86400 })).toString("base64url");
  return `${body}.${signature(secret, body)}`;
}

export function verifySession(token: string | undefined, secret: string, now = Date.now()) {
  if (!token) return false;
  const [body, mac, ...rest] = token.split(".");
  if (!body || !mac || rest.length) return false;
  const expected = Buffer.from(signature(secret, body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  try {
    const { iat, exp } = JSON.parse(Buffer.from(body, "base64url").toString());
    const seconds = now / 1000;
    return Number.isFinite(iat) && Number.isFinite(exp) && iat <= seconds + 60 && seconds < exp;
  } catch {
    return false;
  }
}

/** Only a path on this site: never another host, never a protocol-relative address. */
export function safeNext(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return "/";
  try {
    const url = new URL(value, "http://atlas.invalid");
    if (url.origin !== "http://atlas.invalid") return "/";
    if (/^\/login(\/|$)/.test(url.pathname)) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

/** Secure everywhere except plain http on this computer. */
export function cookieOptions(host: string | null | undefined, protocol: string | null | undefined) {
  const local = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host ?? "");
  return {
    httpOnly: true,
    secure: !(local && protocol !== "https"),
    sameSite: "strict" as const,
    path: "/",
    maxAge: sessionDays * 86400,
  };
}
