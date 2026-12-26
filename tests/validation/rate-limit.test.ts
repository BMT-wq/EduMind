import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertRateLimit,
  clientRateKey,
  rateLimitBucketCount,
  resetRateLimits,
  FORGOT_RATE_LIMIT,
  FORGOT_RATE_WINDOW_MS,
  LOGIN_RATE_LIMIT,
  LOGIN_RATE_WINDOW_MS,
} from "@/shared/rate-limit";

const env = process.env as Record<string, string | undefined>;
const originalTrustProxy = env.TRUST_PROXY;
const originalNodeEnv = env.NODE_ENV;

function req(headers: Record<string, string>): Request {
  return new Request("http://localhost:3000/api/auth/login", { method: "POST", headers });
}

describe("rate limit hardening (SA-25)", () => {
  beforeEach(() => {
    resetRateLimits();
    delete env.TRUST_PROXY;
    env.NODE_ENV = "test";
  });

  afterEach(() => {
    if (originalTrustProxy === undefined) delete env.TRUST_PROXY;
    else env.TRUST_PROXY = originalTrustProxy;
    if (originalNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = originalNodeEnv;
    resetRateLimits();
  });

  it("A: TRUST_PROXY=true uses the last X-Forwarded-For entry (real peer)", () => {
    env.TRUST_PROXY = "true";
    expect(
      clientRateKey(
        req({ "x-forwarded-for": "1.2.3.4, 9.9.9.9" }),
        "auth-login",
        "victim@test.local",
      ),
    ).toBe("auth-login:ip:9.9.9.9");
    expect(
      clientRateKey(
        req({ "x-forwarded-for": "5.6.7.8, 9.9.9.9" }),
        "auth-login",
        "victim@test.local",
      ),
    ).toBe("auth-login:ip:9.9.9.9");
  });

  it("B: TRUST_PROXY=true missing/invalid header never uses fake IP or global unknown bucket", () => {
    env.TRUST_PROXY = "true";
    expect(clientRateKey(req({}), "auth-login", "a@test.local")).toBe(
      "auth-login:account:a@test.local",
    );
    expect(
      clientRateKey(
        req({ "x-forwarded-for": "9.9.9.9, not-an-ip" }),
        "auth-login",
        "a@test.local",
      ),
    ).toBe("auth-login:account:a@test.local");
    expect(clientRateKey(req({ "x-real-ip": "9.9.9.9" }), "auth-login", "a@test.local")).toBe(
      "auth-login:account:a@test.local",
    );
  });

  it("C: TRUST_PROXY=false ignores client-supplied headers", () => {
    for (const value of ["1", "TRUE", "false", ""]) {
      env.TRUST_PROXY = value;
      expect(
        clientRateKey(req({ "x-forwarded-for": "1.2.3.4" }), "auth-login", "a@test.local"),
      ).toBe("auth-login:account:a@test.local");
    }
    delete env.TRUST_PROXY;
    const key1 = clientRateKey(
      req({ "x-forwarded-for": "1.2.3.4" }),
      "auth-login",
      "a@test.local",
    );
    const key2 = clientRateKey(
      req({ "x-forwarded-for": "5.6.7.8" }),
      "auth-login",
      "a@test.local",
    );
    expect(key1).toBe("auth-login:account:a@test.local");
    expect(key2).toBe(key1);
    expect(clientRateKey(req({ "x-forwarded-for": "1.2.3.4" }), "auth-login")).toBe(
      "auth-login:local",
    );
  });

  it("D: production without trusted proxy/IP uses per-account key and fails closed without account", () => {
    env.NODE_ENV = "production";
    expect(
      clientRateKey(req({ "x-forwarded-for": "1.2.3.4" }), "auth-login", "A@Test.Local"),
    ).toBe("auth-login:account:a@test.local");
    expect(() => clientRateKey(req({ "x-forwarded-for": "1.2.3.4" }), "auth-login")).toThrowError(
      expect.objectContaining({ status: 500, code: "RATE_LIMIT_CONFIG" }),
    );

    env.TRUST_PROXY = "true";
    expect(() => clientRateKey(req({}), "auth-forgot")).toThrowError(
      expect.objectContaining({ status: 500, code: "RATE_LIMIT_CONFIG" }),
    );
  });

  it("E: two accounts without trusted IP do not lock each other out", () => {
    env.NODE_ENV = "production";
    const alice = clientRateKey(req({}), "auth-login", "alice@test.local");
    const bob = clientRateKey(req({}), "auth-login", "bob@test.local");
    expect(alice).not.toBe(bob);

    for (let i = 0; i < LOGIN_RATE_LIMIT; i += 1) {
      assertRateLimit(alice, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000);
    }
    expect(() =>
      assertRateLimit(alice, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000),
    ).toThrowError(expect.objectContaining({ status: 429, code: "RATE_LIMITED" }));
    expect(() =>
      assertRateLimit(bob, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000),
    ).not.toThrow();
  });

  it("F: 11th login and 6th forgot-password are blocked with 429 RATE_LIMITED", () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT; i += 1) {
      expect(() => assertRateLimit("login-key", LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000)).not.toThrow();
    }
    expect(() => assertRateLimit("login-key", LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000)).toThrowError(
      expect.objectContaining({ status: 429, code: "RATE_LIMITED" }),
    );

    for (let i = 0; i < FORGOT_RATE_LIMIT; i += 1) {
      expect(() => assertRateLimit("forgot-key", FORGOT_RATE_LIMIT, FORGOT_RATE_WINDOW_MS, 1000)).not.toThrow();
    }
    expect(() => assertRateLimit("forgot-key", FORGOT_RATE_LIMIT, FORGOT_RATE_WINDOW_MS, 1000)).toThrowError(
      expect.objectContaining({ status: 429, code: "RATE_LIMITED" }),
    );
  });

  it("spoofing a new header IP does not bypass the limit while TRUST_PROXY is off", () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT; i += 1) {
      const key = clientRateKey(
        req({ "x-forwarded-for": `10.0.0.${i + 1}` }),
        "auth-login",
        "a@test.local",
      );
      assertRateLimit(key, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000);
    }
    const key = clientRateKey(
      req({ "x-forwarded-for": "10.0.0.99" }),
      "auth-login",
      "a@test.local",
    );
    expect(() => assertRateLimit(key, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS, 1000)).toThrowError(
      expect.objectContaining({ status: 429, code: "RATE_LIMITED" }),
    );
  });

  it("sweeps expired buckets lazily without timers", () => {
    assertRateLimit("a", 5, 1000, 1000);
    assertRateLimit("b", 5, 1000, 1000);
    expect(rateLimitBucketCount()).toBe(2);
    assertRateLimit("c", 5, 1000, 62_000);
    expect(rateLimitBucketCount()).toBe(1);
  });

  it("caps the map size so unique keys cannot grow memory unbounded", () => {
    for (let i = 0; i < 5100; i += 1) {
      assertRateLimit(`k-${i}`, 5, 60_000, 1000);
    }
    expect(rateLimitBucketCount()).toBeLessThanOrEqual(5000);
  });
});
