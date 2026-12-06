import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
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

export default async function proxy(request: NextRequest) {
  if (PUBLIC_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!(await verifySessionToken(token))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // 只排除 Next 的靜態資源，其餘路徑一律進 proxy，再由 PUBLIC_PATHS 精確放行
  matcher: ["/((?!_next/static|_next/image).*)"],
};
