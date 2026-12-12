import { asc } from "drizzle-orm";
import { Suspense } from "react";
import { addRecurring, deleteRecurring } from "@/app/actions";
import { DeleteButton } from "@/app/delete-button";
import { RecurringScheduleFields } from "@/app/recurring-schedule-fields";
import { getDb } from "@/db";
import { recurringExpenses } from "@/db/schema";
import { CATEGORIES } from "@/lib/categories";
import { BlockSkeleton } from "../block-skeleton";

// 每次請求都讀最新規則，避免建置時打 DB 產生靜態快照
export const dynamic = "force-dynamic";

const INPUT_CLS =
  "rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:text-sm";

function formatAmount(value: string | number): string {
  return Math.round(Number(value)).toLocaleString("zh-TW");
}

/** 規則的排程文字，如「每月 1 號」「每年 3 月 15 號」「每 2 個月 3 號（1、3、5…月）」 */
function scheduleLabel(rule: {
  frequency: string;
  dayOfMonth: number;
  monthOfYear: number | null;
  intervalMonths: number | null;
}): string {
  if (rule.frequency === "yearly" && rule.monthOfYear) {
    return `每年 ${rule.monthOfYear} 月 ${rule.dayOfMonth} 號`;
  }
  if (rule.frequency === "interval" && rule.monthOfYear && rule.intervalMonths) {
    const step = rule.intervalMonths;
    const start = rule.monthOfYear;
    const months = Array.from(
      { length: 12 / step },
      (_, i) => ((start - 1 + i * step) % 12) + 1,
    ).sort((a, b) => a - b);
    return `每 ${step} 個月 ${rule.dayOfMonth} 號（${months.join("、")} 月）`;
  }
  return `每月 ${rule.dayOfMonth} 號`;
}

/** 全部定期支出規則（execute() 讓查詢立刻開始，不等區塊 await 才送出） */
function fetchRules() {
  return getDb()
    .select()
    .from(recurringExpenses)
    .orderBy(asc(recurringExpenses.dayOfMonth), asc(recurringExpenses.id))
    .execute();
}

type RecurringRules = Awaited<ReturnType<typeof fetchRules>>;

/** 定期支出頁：標題與新增表單先出，規則清單等資料到了再顯示（Suspense 串流） */
export default async function RecurringPage() {
  const rulesPromise = fetchRules();

  return (
    <>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-gray-950 dark:text-gray-50">
          定期支出
        </h1>
        <p className="mt-1 max-w-[55ch] text-sm leading-7 text-gray-600 dark:text-gray-400 text-pretty">
          固定的支出（房租、保險費…）設定後，開啟網站時會自動把到期的款項補進記帳；就算當天沒開網站，下次開啟也會補齊。可選每月、每 N 個月或每年；設
          29–31 號遇到較短的月份會落在月底。
        </p>

        <form
          action={addRecurring}
          className="mt-6 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10 sm:grid-cols-[1fr_8rem]"
        >
          {/* 排程：頻率 + 間隔（每 N 個月才用）+ 月（每年／每 N 個月才用）+ 日 */}
          <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <RecurringScheduleFields inputClassName={INPUT_CLS} />
            <span className="text-xs text-gray-400 dark:text-gray-500">每 N 個月的「月」填任一扣款月</span>
          </div>
          <input
            type="text"
            name="vendor"
            placeholder="名目（如：房租）"
            required
            className={`${INPUT_CLS} col-span-2`}
          />
          <input
            type="number"
            name="amount"
            placeholder="金額"
            step="any"
            required
            className={`${INPUT_CLS} col-span-2 sm:col-span-1`}
          />
          <select
            name="category"
            defaultValue="房租"
            className={`${INPUT_CLS} col-span-2 sm:col-span-1`}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
          <label className="col-span-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            到期
            <input
              type="month"
              name="endMonth"
              className={`${INPUT_CLS} flex-1`}
            />
            <span className="text-xs text-gray-400 dark:text-gray-500">留空＝無期限</span>
          </label>
          <button
            type="submit"
            className="col-span-2 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:py-2 sm:text-sm"
          >
            新增
          </button>
        </form>

        <Suspense fallback={<BlockSkeleton className="mt-6 h-48" />}>
          <RecurringListSection rulesPromise={rulesPromise} />
        </Suspense>
    </>
  );
}

async function RecurringListSection({
  rulesPromise,
}: {
  rulesPromise: Promise<RecurringRules>;
}) {
  const rules = await rulesPromise;

  return (
    <>
        {rules.length === 0 ? (
          <p className="mt-12 text-center text-sm leading-7 text-gray-600 dark:text-gray-400">
            還沒有定期支出，新增一筆吧。
          </p>
        ) : (
          <ul className="mt-6 space-y-2">
            {rules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-center gap-3 rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
              >
                <span className="w-24 shrink-0 text-xs leading-5 text-gray-600 dark:text-gray-400">
                  {scheduleLabel(rule)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-gray-950 dark:text-gray-50">
                    {rule.vendor}
                  </span>
                  {rule.endMonth && (
                    <span className="block text-xs text-gray-400 dark:text-gray-500">
                      至 {rule.endMonth}
                    </span>
                  )}
                </span>
                <span className="shrink-0 rounded-full bg-gray-950/[0.025] dark:bg-white/[0.025] px-2 py-0.5 text-xs text-gray-600 dark:text-gray-400 ring-1 ring-inset ring-gray-950/5 dark:ring-white/5">
                  {rule.category}
                </span>
                <span className="shrink-0 text-right text-sm font-medium text-gray-950 dark:text-gray-50">
                  {formatAmount(rule.amount)}
                </span>
                <DeleteButton
                  id={rule.id}
                  action={deleteRecurring}
                  message="確定刪除這個定期支出？已產生的紀錄會保留。"
                />
              </li>
            ))}
          </ul>
        )}
    </>
  );
}
