import { and, desc, gte, isNull, lt, lte, sql } from "drizzle-orm";
import Link from "next/link";
import { addExpense } from "@/app/actions";
import { AddPanel } from "@/app/add-panel";
import { BookkeepingChartsPanel } from "@/app/bookkeeping-charts-panel";
import { BudgetAlert } from "@/app/budget-alert";
import { CategorySelect } from "@/app/category-select";
import { DeleteButton } from "@/app/delete-button";
import { ExpenseAddModes } from "@/app/expense-add-modes";
import { MonthPicker } from "@/app/month-picker";
import { SubmitButton } from "@/app/submit-button";
import { getDb } from "@/db";
import { expenses, payables } from "@/db/schema";
import { getBudgetStatus } from "@/lib/budget-query";
import { CATEGORIES, isCategory } from "@/lib/categories";
import { shiftMonth, todayTaipei } from "@/lib/dates";
import { generateRecurringExpenses } from "@/lib/generate-recurring";
import { duePayablesSummary } from "@/lib/payables";

function formatAmount(value: string | number): string {
  return Math.round(Number(value)).toLocaleString("zh-TW");
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; category?: string }>;
}) {
  const { month: monthParam, category: categoryParam } = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(monthParam ?? "")
    ? (monthParam as string)
    : todayTaipei().slice(0, 7);
  const filter =
    categoryParam && isCategory(categoryParam) ? categoryParam : undefined;

  // 開頁時補產生到期的定期支出
  await generateRecurringExpenses();

  // 預算提醒一律看「實際當月」，與正在檢視的月份無關
  const today = todayTaipei();
  const currentBudget = await getBudgetStatus(today.slice(0, 7));
  const overBudget = currentBudget.filter((s) => s.over);

  const db = getDb();
  // 待繳提醒：逾期或今年到期、尚未繳的款項
  const duePayables = duePayablesSummary(
    await db
      .select({ dueDate: payables.dueDate, paidOn: payables.paidOn, amount: payables.amount })
      .from(payables)
      .where(and(isNull(payables.paidOn), lte(payables.dueDate, `${today.slice(0, 4)}-12-31`))),
    today,
  );
  const rows = await db.query.expenses.findMany({
    where: and(
      gte(expenses.date, `${month}-01`),
      lt(expenses.date, `${shiftMonth(month, 1)}-01`),
    ),
    with: { items: true },
    orderBy: [desc(expenses.date), desc(expenses.id)],
  });

  // 每月加總（趨勢線圖、當年支出用），區間切換在前端做
  const monthExpr = sql<string>`to_char(${expenses.date}, 'YYYY-MM')`;
  const trend = await db
    .select({
      month: monthExpr,
      total: sql<number>`sum(${expenses.amount})::float`,
    })
    .from(expenses)
    .groupBy(monthExpr)
    .orderBy(monthExpr);

  // 每月 × 分類加總（當月與年度圓餅圖用，年度可選任一年故取全部）
  const categoryByMonth = await db
    .select({
      month: monthExpr,
      category: expenses.category,
      total: sql<number>`sum(${expenses.amount})::float`,
    })
    .from(expenses)
    .groupBy(monthExpr, expenses.category);

  // 主卡預算條：檢視月份有設預算的分類合計
  const viewedBudget =
    month === today.slice(0, 7) ? currentBudget : await getBudgetStatus(month);
  const budget =
    viewedBudget.length > 0
      ? {
          budget: viewedBudget.reduce((s, b) => s + b.budget, 0),
          spent: viewedBudget.reduce((s, b) => s + b.spent, 0),
        }
      : null;

  const total = rows.reduce((sum, row) => sum + Number(row.amount), 0);
  const byCategory = new Map<string, number>();
  for (const row of rows) {
    byCategory.set(
      row.category,
      (byCategory.get(row.category) ?? 0) + Number(row.amount),
    );
  }
  const categorySummary = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);

  // 列表依分類過濾；總計與圖表維持整月數據
  const visible = filter
    ? rows.filter((row) => row.category === filter)
    : rows;
  const monthHref = (m: string) =>
    filter ? `/expenses?month=${m}&category=${encodeURIComponent(filter)}` : `/expenses?month=${m}`;

  return (
    <>
        <BudgetAlert overBudget={overBudget} today={today} />
        {duePayables.count > 0 && (
          <Link
            href="/expenses/payables"
            className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 px-4 py-3 text-sm ring-1 ring-inset ring-amber-500/20 dark:ring-amber-400/30 hover:bg-amber-100 dark:hover:bg-amber-950/40"
          >
            <span className="text-amber-800 dark:text-amber-300">
              今年有 {duePayables.count} 筆待繳款項，合計 {formatAmount(duePayables.total)}
            </span>
            <span className="shrink-0 text-amber-700 dark:text-amber-400">前往 →</span>
          </Link>
        )}
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-2">
            <Link
              href={monthHref(shiftMonth(month, -1))}
              className="rounded-full px-2 py-1 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-950/5 dark:hover:bg-white/5"
              aria-label="上個月"
            >
              ←
            </Link>
            <MonthPicker month={month} basePath="/expenses" />
            <Link
              href={monthHref(shiftMonth(month, 1))}
              className="rounded-full px-2 py-1 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-950/5 dark:hover:bg-white/5"
              aria-label="下個月"
            >
              →
            </Link>
          </div>
        </div>

        {(categoryByMonth.length > 0 || trend.length > 0) && (
          <BookkeepingChartsPanel
            categoryByMonth={categoryByMonth}
            trend={trend}
            month={month}
            budget={budget}
          />
        )}

        <AddPanel title="支出明細" buttonLabel="新增支出">
        <ExpenseAddModes
          manual={
        <form
          action={addExpense}
          className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10 sm:grid-cols-[10rem_1fr_7rem_auto_auto]"
        >
          {/* 手機排序：店家全寬 → 日期+金額 → 分類+新增；text-base 避免 iOS 聚焦自動縮放 */}
          <input
            type="date"
            name="date"
            defaultValue={todayTaipei()}
            required
            className="order-2 rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:text-sm"
          />
          <input
            type="text"
            name="vendor"
            placeholder="店家或描述"
            required
            className="order-1 col-span-2 rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:col-span-1 sm:text-sm"
          />
          <input
            type="number"
            name="amount"
            placeholder="金額"
            step="any"
            required
            className="order-3 rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:text-sm"
          />
          <select
            name="category"
            className="order-4 rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:order-none sm:text-sm"
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
          <SubmitButton
            pendingLabel="新增中"
            className="order-5 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:order-none sm:py-2 sm:text-sm"
          >
            新增
          </SubmitButton>
        </form>
          }
        />
        </AddPanel>

        {categorySummary.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            <li>
              <Link
                href={`/expenses?month=${month}`}
                className={
                  !filter
                    ? "block rounded-full bg-gray-950 dark:bg-emerald-400 px-3 py-1.5 text-xs font-medium text-white dark:text-gray-950"
                    : "block rounded-full bg-white dark:bg-gray-900 px-3 py-1.5 text-xs text-gray-600 dark:text-gray-400 ring-1 ring-gray-950/10 dark:ring-white/10 hover:bg-gray-950/5 dark:hover:bg-white/5"
                }
              >
                全部{" "}
                <span className={!filter ? "" : "font-medium text-gray-950 dark:text-gray-50"}>
                  {formatAmount(total)}
                </span>
              </Link>
            </li>
            {categorySummary.map(([category, sum]) => {
              const active = category === filter;
              return (
                <li key={category}>
                  <Link
                    href={
                      active
                        ? `/expenses?month=${month}`
                        : `/expenses?month=${month}&category=${encodeURIComponent(category)}`
                    }
                    className={
                      active
                        ? "block rounded-full bg-gray-950 dark:bg-emerald-400 px-3 py-1.5 text-xs font-medium text-white dark:text-gray-950"
                        : "block rounded-full bg-white dark:bg-gray-900 px-3 py-1.5 text-xs text-gray-600 dark:text-gray-400 ring-1 ring-gray-950/10 dark:ring-white/10 hover:bg-gray-950/5 dark:hover:bg-white/5"
                    }
                  >
                    {category}{" "}
                    <span className={active ? "" : "font-medium text-gray-950 dark:text-gray-50"}>
                      {formatAmount(sum)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {rows.length === 0 ? (
          <p className="mt-12 text-center text-sm leading-7 text-gray-600 dark:text-gray-400">
            這個月還沒有任何支出紀錄，新增一筆或到「匯入 CSV」匯入電子發票。
          </p>
        ) : visible.length === 0 ? (
          <p className="mt-12 text-center text-sm leading-7 text-gray-600 dark:text-gray-400">
            「{filter}」這個月沒有紀錄，點「全部」清除篩選。
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {visible.map((row) => {
              const summary = (
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  {/* 手機第一行：店名 + 金額；桌面攤平成單行（sm:contents + order 排序） */}
                  <div className="flex min-w-0 items-center gap-3 sm:contents">
                    <span className="min-w-0 flex-1 sm:order-2">
                      <span className="block truncate text-sm text-gray-950 dark:text-gray-50">
                        {row.vendor}
                      </span>
                      {row.items.length > 0 && (
                        <span className="block text-xs text-gray-400 dark:text-gray-500">
                          {row.items.length} 項明細
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-right text-base font-semibold text-gray-950 dark:text-gray-50 sm:order-4 sm:w-20 sm:text-sm sm:font-medium">
                      {formatAmount(row.amount)}
                    </span>
                  </div>
                  {/* 手機第二行：日期 + 分類 + 刪除 */}
                  <div className="flex items-center gap-3 sm:contents">
                    <span className="shrink-0 font-mono text-xs text-gray-600 dark:text-gray-400 sm:order-1 sm:w-12">
                      {row.date.slice(5).replace("-", "/")}
                    </span>
                    <span className="sm:order-3">
                      <CategorySelect id={row.id} value={row.category} />
                    </span>
                    <span className="ml-auto sm:order-5 sm:ml-0">
                      <DeleteButton id={row.id} />
                    </span>
                  </div>
                </div>
              );

              return (
                <li
                  key={row.id}
                  className="rounded-xl bg-white dark:bg-gray-900 p-1 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                >
                  {row.items.length > 0 ? (
                    <details>
                      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 hover:bg-gray-950/[0.025] dark:hover:bg-white/[0.025]">
                        {summary}
                      </summary>
                      <ul className="m-2 space-y-1 rounded-lg bg-gray-950/[0.025] dark:bg-white/[0.025] p-3 ring-1 ring-inset ring-gray-950/5 dark:ring-white/5">
                        {row.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-4 text-xs leading-6 text-gray-600 dark:text-gray-400"
                          >
                            <span className="min-w-0 truncate">{item.name}</span>
                            <span className="shrink-0">
                              {formatAmount(item.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <div className="flex items-center gap-3 rounded-lg px-3 py-2">
                      {summary}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
    </>
  );
}
