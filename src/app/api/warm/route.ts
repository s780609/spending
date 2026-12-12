import { warmDb } from "@/lib/db-warmup";

export const dynamic = "force-dynamic";

/**
 * 喚醒資料庫用（需登入，由 proxy 擋）。
 * App 從背景切回前景時呼叫，資料庫休眠了就先叫醒，接著點頁面才不用等。
 */
export async function GET() {
  await warmDb();
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
