import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clientIp,
  generateSessionToken,
  getAuthConfig,
  hashSessionToken,
  isLoginLocked,
  isWellFormedToken,
  LOGIN_MAX_FAILURES_GLOBAL,
  LOGIN_MAX_FAILURES_PER_IP,
  safeEqual,
} from "./auth";

const SECRET = "0123456789abcdef0123456789abcdef";

describe("getAuthConfig", () => {
  it("密碼與金鑰齊全時回傳設定", () => {
    expect(getAuthConfig({ APP_PASSWORD: "pw", AUTH_SECRET: SECRET })).toEqual({
      password: "pw",
      secret: SECRET,
    });
  });

  it("缺少 APP_PASSWORD 時拒絕（fail closed）", () => {
    expect(getAuthConfig({ AUTH_SECRET: SECRET })).toBeNull();
    expect(getAuthConfig({ APP_PASSWORD: "", AUTH_SECRET: SECRET })).toBeNull();
  });

  it("缺少或過短的 AUTH_SECRET 時拒絕", () => {
    expect(getAuthConfig({ APP_PASSWORD: "pw" })).toBeNull();
    expect(getAuthConfig({ APP_PASSWORD: "pw", AUTH_SECRET: "short" })).toBeNull();
  });
});

describe("safeEqual", () => {
  it("相同字串為 true", () => {
    expect(safeEqual("correct horse", "correct horse")).toBe(true);
  });

  it("不同字串或長度不同為 false", () => {
    expect(safeEqual("correct horse", "correct hors")).toBe(false);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});

describe("session token", () => {
  const config = { password: "pw", secret: SECRET };

  it("每次產生不同且格式正確的 token", () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a).not.toBe(b);
    expect(isWellFormedToken(a)).toBe(true);
  });

  it("格式不符的 cookie 直接拒絕", () => {
    expect(isWellFormedToken(undefined)).toBe(false);
    expect(isWellFormedToken("")).toBe(false);
    expect(isWellFormedToken("a".repeat(64))).toBe(false);
    expect(isWellFormedToken(`${"a".repeat(42)}!`)).toBe(false);
  });

  it("hash 固定且不等於 token 本身", () => {
    const token = generateSessionToken();
    expect(hashSessionToken(token, config)).toBe(hashSessionToken(token, config));
    expect(hashSessionToken(token, config)).not.toContain(token);
  });

  it("改密碼或金鑰後 hash 不同（舊 session 失效）", () => {
    const token = generateSessionToken();
    const original = hashSessionToken(token, config);
    expect(hashSessionToken(token, { ...config, password: "new" })).not.toBe(
      original,
    );
    expect(
      hashSessionToken(token, { ...config, secret: `${SECRET}x` }),
    ).not.toBe(original);
  });
});

describe("isLoginLocked", () => {
  it("未達上限不鎖", () => {
    expect(
      isLoginLocked({ ip: LOGIN_MAX_FAILURES_PER_IP - 1, global: 0 }),
    ).toBe(false);
  });

  it("單一 IP 或全站達上限即鎖定", () => {
    expect(isLoginLocked({ ip: LOGIN_MAX_FAILURES_PER_IP, global: 0 })).toBe(
      true,
    );
    expect(isLoginLocked({ ip: 0, global: LOGIN_MAX_FAILURES_GLOBAL })).toBe(
      true,
    );
  });
});

describe("clientIp", () => {
  const headers = (values: Record<string, string>) => ({
    get: (name: string) => values[name] ?? null,
  });

  it("取 x-forwarded-for 第一段", () => {
    expect(clientIp(headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe(
      "1.2.3.4",
    );
  });

  it("退而使用 x-real-ip，都沒有時為 unknown", () => {
    expect(clientIp(headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(headers({}))).toBe("unknown");
  });
});

describe("Server Actions 登入檢查", () => {
  // Server Action 是可直接 POST 的公開端點，proxy 被繞過時只能靠這行擋
  it("除了 login / logout 之外，每個 action 第一行都是 requireAuth()", () => {
    const source = readFileSync(
      join(__dirname, "../app/actions.ts"),
      "utf8",
    );
    const PUBLIC_ACTIONS = new Set(["login", "logout"]);
    const pattern = /export async function (\w+)\([\s\S]*?\)[^{]*\{\n(.*)\n/g;
    const unguarded: string[] = [];
    let total = 0;
    for (const match of source.matchAll(pattern)) {
      const [, name, firstLine] = match;
      if (PUBLIC_ACTIONS.has(name)) {
        continue;
      }
      total += 1;
      if (firstLine.trim() !== "await requireAuth();") {
        unguarded.push(name);
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(unguarded).toEqual([]);
  });
});
