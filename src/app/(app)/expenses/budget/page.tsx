import { Suspense } from "react";
import { addBudget, deleteBudget } from "@/app/actions";
import { DeleteButton } from "@/app/delete-button";
import { getDb } from "@/db";
import { budgets } from "@/db/schema";
import { asc } from "drizzle-orm";
import { CATEGORIES } from "@/lib/categories";
import { getBudgetStatus } from "@/lib/budget-query";
import { todayTaipei } from "@/lib/dates";
import type { BudgetStatus } from "@/lib/budget";
import { BlockSkeleton } from "../block-skeleton";

// 每次請求都讀最新花費與預算，避免建置時打 DB 產生靜態快照
export const dynamic = "force-dynamic";

function formatAmount(value: string | number): string {
  return Math.round(Number(value)).toLocaleString("zh-TW");
}

// 可設定預算的分類（排除「未分類」這種暫存桶）
const BUDGET_CATEGORIES = CATEGORIES.filter((c) => c !== "未分類");

/**
 * 預算頁：標題與設定表單先出，預算清單等資料到了再顯示（Suspense 串流）。
 * 預算狀態與預算 id 兩個查詢互不相依，同時開始。
 */
export default async function BudgetPage() {
  const month = todayTaipei().slice(0, 7);
  const statusPromise = getBudgetStatus(month);
  // 取 id 供刪除用（getBudgetStatus 只回狀態，不含 id）
  const idByCategoryPromise = getDb()
    .select()
    .from(budgets)
    .orderBy(asc(budgets.category), asc(budgets.id))
    .then((rows) => new Map(rows.map((r) => [r.category, r.id])));

  return (
    <>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-gray-950 dark:text-gray-50">
        預算
      </h1>
      <p className="mt-1 max-w-[62ch] text-sm leading-7 text-gray-600 dark:text-gray-400 text-pretty">
        為各分類設定每月預算（例如手遊）。以「{month}」當月已入帳花費對比月預算，
        超支時卡片轉紅並顯示超支金額。重複設定同一分類即更新金額。
      </p>

      <form
        action={addBudget}
        className="mt-6 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10 sm:grid-cols-[1fr_8rem_auto]"
      >
        <select
          name="category"
          defaultValue="手遊"
          className="order-1 col-span-2 rounded-lg bg-white dark:bg-gray-800 px-3 py-2 text-base text-gray-950 dark:text-gray-50 ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:col-span-1 sm:text-sm"
        >
          {BUDGET_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
        <input
          type="number"
          name="amount"
          placeholder="每月預算"
          min={0}
          step="any"
          required
          className="order-2 rounded-lg bg-white dark:bg-gray-800 px-3 py-2 text-base text-gray-950 dark:text-gray-50 placeholder:text-gray-400 dark:placeholder:text-gray-500 ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:text-sm"
        />
        <button
          type="submit"
          className="order-3 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:order-none sm:py-2 sm:text-sm"
        >
          設定
        </button>
      </form>

      <Suspense fallback={<BlockSkeleton className="mt-6 h-48" />}>
        <BudgetListSection
          statusPromise={statusPromise}
          idByCategoryPromise={idByCategoryPromise}
        />
      </Suspense>
    </>
  );
}

async function BudgetListSection({
  statusPromise,
  idByCategoryPromise,
}: {
  statusPromise: Promise<BudgetStatus[]>;
  idByCategoryPromise: Promise<Map<string, number>>;
}) {
  // 一起等，任一失敗時另一個的錯誤也有人接
  const [status, idByCategory] = await Promise.all([
    statusPromise,
    idByCategoryPromise,
  ]);

  return (
    <>
      {status.length === 0 ? (
        <p className="mt-12 text-center text-sm leading-7 text-gray-600 dark:text-gray-400">
          還沒有設定任何預算，先設一筆手遊預算吧。
        </p>
      ) : (
        <ul className="mt-6 space-y-2">
          {status.map((s) => {
            const id = idByCategory.get(s.category);
            const pct = Math.min(100, Math.round(s.ratio * 100));
            const ring = s.over
              ? "ring-red-500/30"
              : "ring-gray-950/10 dark:ring-white/10";
            return (
              <li
                key={s.category}
                className={`rounded-xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ${ring}`}
              >
                <div className="flex items-center gap-3">
                  <span className="shrink-0 rounded-full bg-gray-950/[0.025] dark:bg-white/[0.025] px-2 py-0.5 text-xs text-gray-600 dark:text-gray-400 ring-1 ring-inset ring-gray-950/5 dark:ring-white/5">
                    {s.category}
                  </span>
                  <span
                    className={`min-w-0 flex-1 text-right text-sm tabular-nums ${
                      s.over
                        ? "font-semibold text-red-600"
                        : "text-gray-950 dark:text-gray-50"
                    }`}
                  >
                    {formatAmount(s.spent)}
                    <span className="text-gray-400 dark:text-gray-500">
                      {" "}
                      / {formatAmount(s.budget)}
                    </span>
                  </span>
                  {id !== undefined && (
                    <DeleteButton
                      id={id}
                      action={deleteBudget}
                      message={`確定刪除「${s.category}」的預算？`}
                    />
                  )}
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-950/[0.06] dark:bg-white/[0.08]">
                  <div
                    className={`h-full rounded-full ${
                      s.over ? "bg-red-500" : "bg-gray-950 dark:bg-emerald-400"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 text-right text-xs">
                  {s.over ? (
                    <span className="font-medium text-red-600 tabular-nums">
                      已超支 {formatAmount(s.spent - s.budget)}
                    </span>
                  ) : (
                    <span className="text-gray-400 dark:text-gray-500 tabular-nums">
                      結餘 {formatAmount(s.budget - s.spent)}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
