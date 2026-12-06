import { describe, expect, it } from "vitest";
import { buildCsp, generateNonce } from "./csp";

function directive(csp: string, name: string): string | undefined {
  return csp
    .split("; ")
    .find((part) => part.startsWith(`${name} `));
}

describe("generateNonce", () => {
  it("每次不同，且為 16 bytes 的 base64", () => {
    const a = generateNonce();
    expect(a).not.toBe(generateNonce());
    expect(atob(a)).toHaveLength(16);
  });
});

describe("buildCsp", () => {
  it("script-src 只靠 nonce + strict-dynamic，不含 unsafe-inline", () => {
    const script = directive(buildCsp("abc", false), "script-src");
    expect(script).toContain("'nonce-abc'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
  });

  it("只有開發模式允許 unsafe-eval，且不升級 http", () => {
    const csp = buildCsp("abc", true);
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("禁止被嵌入 iframe、禁止 object 與 base 改寫", () => {
    const csp = buildCsp("abc", false);
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
  });
});
