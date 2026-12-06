import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * 登入 session cookie 名稱。
 * production 走 HTTPS，用 `__Host-` 前綴強制 Secure、Path=/、不可設 Domain，
 * 避免子網域或 HTTP 連線覆寫 cookie；本機 http 開發瀏覽器不接受此前綴，改用一般名稱。
 */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production"
    ? "__Host-spending_session"
    : "spending_session";

/** session 絕對有效期限（伺服器端強制，非僅靠 cookie maxAge） */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** AUTH_SECRET 最短長度；太短的金鑰等同沒有保護 */
export const MIN_SECRET_LENGTH = 16;

export interface AuthConfig {
  password: string;
  secret: string;
}

/**
 * 讀取並驗證登入相關環境變數；任何一個缺漏或太短都回傳 null，呼叫端一律視為「拒絕登入」
 * （fail closed），避免漏設變數時 token 變成可預測的固定值。
 */
export function getAuthConfig(
  env: Record<string, string | undefined> = process.env,
): AuthConfig | null {
  const password = env.APP_PASSWORD;
  const secret = env.AUTH_SECRET;
  if (!password || !secret || secret.length < MIN_SECRET_LENGTH) {
    return null;
  }
  return { password, secret };
}

/**
 * 固定時間字串比對：先各自 HMAC 成等長 digest 再用 timingSafeEqual，
 * 回應時間不會因為「前幾個字元猜對」而改變，長度不同也不會提早返回。
 */
export function safeEqual(a: string, b: string): boolean {
  const key = randomBytes(32);
  const digestA = createHmac("sha256", key).update(a).digest();
  const digestB = createHmac("sha256", key).update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

/** 產生新的 session token（256-bit 隨機值），只放在 cookie，不存 DB */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * DB 只存 token 的 HMAC，資料庫外洩也無法反推出可用的 cookie。
 * 把 APP_PASSWORD 一起納入：改密碼或 AUTH_SECRET 後所有舊 session 自動失效。
 */
export function hashSessionToken(token: string, config: AuthConfig): string {
  return createHmac("sha256", config.secret)
    .update(`session:${config.password}:${token}`)
    .digest("hex");
}

/** token 格式檢查：避免拿任意長度的垃圾 cookie 去查 DB */
export function isWellFormedToken(token: string | undefined): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** 登入失敗次數限制 */
export const LOGIN_WINDOW_MINUTES = 15;
/** 同一 IP 在時間窗內最多失敗次數 */
export const LOGIN_MAX_FAILURES_PER_IP = 5;
/** 全站在時間窗內最多失敗次數（防止換 IP 分散猜測） */
export const LOGIN_MAX_FAILURES_GLOBAL = 30;

export function isLoginLocked(failures: {
  ip: number;
  global: number;
}): boolean {
  return (
    failures.ip >= LOGIN_MAX_FAILURES_PER_IP ||
    failures.global >= LOGIN_MAX_FAILURES_GLOBAL
  );
}

/**
 * 取得用戶端 IP。Vercel 會覆寫 x-forwarded-for / x-real-ip 為真實來源，
 * 取第一段即可；拿不到時歸到同一個 "unknown" 桶（仍受全站上限保護）。
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
