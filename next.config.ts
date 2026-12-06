import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * CSP：只允許同源資源。Next 的 hydration 需要 inline script，未改用 nonce 前保留
 * 'unsafe-inline'；開發模式 React 需要 eval 還原錯誤堆疊，所以只在 dev 加 'unsafe-eval'。
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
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

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // 舊瀏覽器的防點擊劫持（新瀏覽器看 CSP frame-ancestors）
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  // 不回傳 X-Powered-By: Next.js，少透露框架資訊
  poweredByHeader: false,
  // pdfjs-dist 依賴 worker / import.meta.url / 字型路徑，被 Next 打包後會在執行期壞掉，
  // 改用原生 Node 載入；@napi-rs/canvas 是 native 模組，提供 pdfjs 需要的 DOMMatrix
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
  // pdfjs 以字串路徑動態載入 worker，Vercel 的檔案追蹤抓不到。用全域 key 把
  // worker 檔包進所有 server 函式，避免 server action 被歸到非 /family/import
  // 的函式時漏掉（Fluid Compute / 靜態頁 + action 情況下較保險）
  outputFileTracingIncludes: {
    "/**": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    // 路由整理前的舊網址（書籤相容）
    return [
      { source: "/import", destination: "/expenses", permanent: true },
      // 匯入頁已併入明細頁的新增面板
      { source: "/expenses/import", destination: "/expenses", permanent: true },
      { source: "/family/import", destination: "/family", permanent: true },
      {
        source: "/recurring",
        destination: "/expenses/recurring",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
