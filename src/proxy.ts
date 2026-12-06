import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { buildCsp, generateNonce } from "@/lib/csp";
import { verifySessionToken } from "@/lib/session";

/**
 * 不需登入的路徑（完整比對，不用前綴，避免 /loginXXX 之類的路徑意外被放行）：
 * - /login：登入頁本身（login action 也在此頁，其他 action 各自用 requireAuth 驗證）
 * - /api/snapshot：由 CRON_SECRET 自行驗證，供 Vercel Cron 呼叫
 * - 圖示與 manifest：iOS 加到主畫面、瀏覽器抓 manifest 時可能不帶 cookie
 */
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/snapshot",
  "/favicon.ico",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-icon.png",
  "/manifest.webmanifest",
]);

/** 驗證失敗或 DB 出錯都視為未登入（導回登入頁），不讓整站變成 500 */
async function isAuthenticated(request: NextRequest): Promise<boolean> {
  try {
    return await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  } catch (error) {
    console.error("[proxy] session 驗證失敗，視為未登入：", error);
    return false;
  }
}

export default async function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development");

  let response: NextResponse;
  if (
    PUBLIC_PATHS.has(request.nextUrl.pathname) ||
    (await isAuthenticated(request))
  ) {
    // Next 渲染時從 request 的 CSP header 取出 nonce，自動套到 script 上
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
    response = NextResponse.next({ request: { headers: requestHeaders } });
  } else {
    response = NextResponse.redirect(new URL("/login", request.url));
  }
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // 只排除 Next 的靜態資源，其餘路徑一律進 proxy，再由 PUBLIC_PATHS 精確放行
  matcher: ["/((?!_next/static|_next/image).*)"],
};
