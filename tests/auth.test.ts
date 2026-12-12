import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AuthConfigError, cookieOptions, hashPassword, loginConfig, safeNext, signSession, verifyPassword, verifySession,
} from "../lib/auth";
import { decideGate } from "../lib/auth-gate";
import { createLimiter } from "../lib/login-limit";

const secret = "s".repeat(32);

describe("password hash", () => {
  it("verifies the right password and rejects others", async () => {
    const hash = await hashPassword("correct horse");
    expect(hash).toMatch(/^scrypt\$65536\$8\$1\$[^$]+\$[^$]+$/);
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("salts every hash and rejects malformed ones", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
    for (const bad of ["", "plain", "scrypt$1$2$3$4", "scrypt$x$8$1$AA==$AA==", "bcrypt$65536$8$1$AA==$AA=="]) {
      expect(await verifyPassword("same", bad)).toBe(false);
    }
  });
});

describe("login config", () => {
  it("is off without a hash", () => {
    expect(loginConfig({})).toEqual({ enabled: false });
    expect(loginConfig({ ATLAS_SESSION_SECRET: "x" })).toEqual({ enabled: false });
  });

  it("needs a long secret when on", () => {
    expect(() => loginConfig({ ATLAS_PASSWORD_HASH: "h" })).toThrow(AuthConfigError);
    expect(() => loginConfig({ ATLAS_PASSWORD_HASH: "h", ATLAS_SESSION_SECRET: "short" })).toThrow(AuthConfigError);
    expect(loginConfig({ ATLAS_PASSWORD_HASH: "h", ATLAS_SESSION_SECRET: secret })).toEqual({ enabled: true, hash: "h", secret });
  });
});

describe("session token", () => {
  const now = Date.UTC(2026, 0, 1);

  it("verifies until it expires", () => {
    const token = signSession(secret, now);
    expect(verifySession(token, secret, now + 1000)).toBe(true);
    expect(verifySession(token, secret, now + 29 * 86400_000)).toBe(true);
    expect(verifySession(token, secret, now + 30 * 86400_000)).toBe(false);
  });

  it("rejects another secret, tampering and junk", () => {
    const token = signSession(secret, now);
    const [body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ iat: 0, exp: 9e9 })).toString("base64url");
    expect(verifySession(token, "t".repeat(32), now)).toBe(false);
    expect(verifySession(`${forged}.${mac}`, secret, now)).toBe(false);
    expect(verifySession(`${body}.${mac}x`, secret, now)).toBe(false);
    expect(verifySession(`${body}.`, secret, now)).toBe(false);
    for (const junk of [undefined, "", "abc", "a.b.c"]) expect(verifySession(junk, secret, now)).toBe(false);
  });

  it("rejects a token issued in the future", () => {
    expect(verifySession(signSession(secret, now + 3600_000), secret, now)).toBe(false);
  });
});

describe("safeNext", () => {
  it("keeps paths on this site", () => {
    expect(safeNext("/story")).toBe("/story");
    expect(safeNext("/prose?chapter=a&x=1")).toBe("/prose?chapter=a&x=1");
  });

  it("drops everything else", () => {
    for (const bad of [undefined, "", "story", "//evil.test", "/\\evil.test", "https://evil.test", "javascript:alert(1)", "/\nx", "/login", "/login/submit?x=1"]) {
      expect(safeNext(bad)).toBe("/");
    }
  });
});

describe("cookie options", () => {
  it("is secure except on http localhost", () => {
    expect(cookieOptions("example.org", "https")).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict", path: "/" });
    expect(cookieOptions("127.0.0.1:3000", "http").secure).toBe(false);
    expect(cookieOptions("localhost:3000", "http").secure).toBe(false);
    expect(cookieOptions("localhost:3000", "https").secure).toBe(true);
    expect(cookieOptions("example.org", "http").secure).toBe(true);
  });
});

describe("login limiter", () => {
  const limits = { perClient: 3, clientWindow: 1000, overall: 5, overallWindow: 10_000 };

  it("limits one client, then lets it back in", () => {
    const limiter = createLimiter(limits);
    for (let at = 0; at < 3; at += 1) {
      expect(limiter.limited("a", at)).toBe(false);
      limiter.fail("a", at);
    }
    expect(limiter.limited("a", 10)).toBe(true);
    expect(limiter.limited("b", 10)).toBe(false);
    expect(limiter.limited("a", 1500)).toBe(false);
  });

  it("clears a client on success", () => {
    const limiter = createLimiter(limits);
    limiter.fail("a", 0); limiter.fail("a", 1); limiter.succeed("a");
    limiter.fail("a", 2);
    expect(limiter.limited("a", 3)).toBe(false);
  });

  it("limits everyone together", () => {
    const limiter = createLimiter(limits);
    for (let index = 0; index < 5; index += 1) limiter.fail(`client-${index}`, index);
    expect(limiter.limited("new", 10)).toBe(true);
    expect(limiter.limited("new", 10_500)).toBe(false);
  });
});

describe("gate", () => {
  const env = { ATLAS_PASSWORD_HASH: "h", ATLAS_SESSION_SECRET: secret };
  const cookie = signSession(secret);

  it("allows everything when login is off", () => {
    for (const pathname of ["/", "/edit", "/story"]) {
      expect(decideGate({ pathname, method: "PATCH", env: {} })).toEqual({ action: "allow" });
    }
  });

  it("sends pages to the login with a safe next", () => {
    expect(decideGate({ pathname: "/story", search: "?a=1", env })).toEqual({ action: "redirect", to: "/login?next=%2Fstory%3Fa%3D1" });
    expect(decideGate({ pathname: "//evil.test", env })).toEqual({ action: "redirect", to: "/login?next=%2F" });
  });

  it("answers handlers and changes with 401", () => {
    expect(decideGate({ pathname: "/edit", method: "PATCH", env })).toEqual({ action: "unauthorized" });
    expect(decideGate({ pathname: "/portrait", env })).toEqual({ action: "unauthorized" });
    expect(decideGate({ pathname: "/chapters/c1/glossary", env })).toEqual({ action: "unauthorized" });
    expect(decideGate({ pathname: "/updates", method: "POST", env })).toEqual({ action: "unauthorized" });
  });

  it("covers every route handler in app", () => {
    const routes: string[] = [];
    const walk = (directory: string) => {
      for (const name of readdirSync(directory)) {
        const full = path.join(directory, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name === "route.ts") routes.push("/" + path.relative("app", directory).split(path.sep).map((part) => part.replace(/^\[.*\]$/, "x")).join("/"));
      }
    };
    walk("app");
    const open = new Set(["/login/submit", "/logout"]);
    for (const pathname of routes.filter((route) => !open.has(route))) {
      expect(decideGate({ pathname, env }), pathname).toEqual({ action: "unauthorized" });
    }
  });

  it("leaves the login, assets and robots open", () => {
    for (const pathname of ["/login", "/login/submit", "/logout", "/_next/static/a.js", "/_next/image", "/favicon.ico", "/icon.png", "/robots.txt"]) {
      expect(decideGate({ pathname, method: "POST", env }), pathname).toEqual({ action: "allow" });
    }
  });

  it("allows a valid session and refuses a bad one", () => {
    expect(decideGate({ pathname: "/edit", method: "PATCH", cookie, env })).toEqual({ action: "allow" });
    expect(decideGate({ pathname: "/", cookie: cookie + "x", env }).action).toBe("redirect");
    expect(decideGate({ pathname: "/", cookie, env: { ...env, ATLAS_SESSION_SECRET: "t".repeat(32) } }).action).toBe("redirect");
  });

  it("fails closed on a missing secret", () => {
    expect(() => decideGate({ pathname: "/", env: { ATLAS_PASSWORD_HASH: "h" } })).toThrow(AuthConfigError);
  });
});

describe("login with bucket storage", () => {
  it("refuses to run without a password hash", () => {
    expect(() => loginConfig({ ATLAS_STORAGE: "s3" })).toThrow(AuthConfigError);
    expect(loginConfig({}).enabled).toBe(false);
  });
});
