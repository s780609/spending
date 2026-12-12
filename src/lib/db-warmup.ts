import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/**
 * 喚醒資料庫：Neon 閒置幾分鐘會自動休眠，第一個查詢要多等它開機。
 * 先送一個極輕的查詢，讓真正要資料的頁面不用再等。失敗只記錄，不影響頁面。
 */
export async function warmDb(): Promise<void> {
  try {
    await getDb().execute(sql`select 1`);
  } catch (error) {
    console.warn("[db-warmup] 喚醒資料庫失敗：", error);
  }
}
