/** 每個請求產生新的 nonce（128-bit 隨機值） */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * 以 nonce 為基礎的 CSP：
 * - script-src 只允許帶本次 nonce 的 script；'strict-dynamic' 讓這些 script 再載入的
 *   chunk 也被信任，不需要 'unsafe-inline'。Next 會從 request 的 CSP header 取出 nonce，
 *   自動加到框架 script 與 inline script 上（頁面必須是動態渲染）。
 * - 開發模式 React 需要 eval 還原錯誤堆疊，只在 dev 加 'unsafe-eval'。
 * - style-src 保留 'unsafe-inline'：SSR 輸出的 style="..." 屬性（圖表、進度條）無法加 nonce。
 */
export function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}
