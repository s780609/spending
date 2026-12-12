import { asc } from "drizzle-orm";
import { Suspense } from "react";
import {
  addPayable,
  deletePayable,
  markPayablePaid,
  undoPayablePaid,
} from "@/app/actions";
import { DeleteButton } from "@/app/delete-button";
import { SubmitButton } from "@/app/submit-button";
import { getDb } from "@/db";
import { payables } from "@/db/schema";
import { CATEGORIES } from "@/lib/categories";
import { todayTaipei } from "@/lib/dates";
import { payableStatus, type PayableStatus } from "@/lib/payables";
import { BlockSkeleton } from "../block-skeleton";

// 每次請求都讀最新資料，避免建置時打 DB 產生靜態快照
export const dynamic = "force-dynamic";

const INPUT_CLS =
  "rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:text-sm";

const STATUS_LABEL: Record<PayableStatus, { text: string; cls: string }> = {
  overdue: {
    text: "已逾期",
    cls: "bg-red-500/10 text-red-700 dark:text-red-400",
  },
  due: {
    text: "今年到期",
    cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  upcoming: {
    text: "未到期",
    cls: "bg-gray-950/5 dark:bg-white/5 text-gray-600 dark:text-gray-400",
  },
  paid: {
    text: "已繳",
    cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
};

function formatAmount(value: string | number): string {
  return Math.round(Number(value)).toLocaleString("zh-TW");
}

/** 全部待繳款項（execute() 讓查詢立刻開始，不等區塊 await 才送出） */
function fetchPayables() {
  return getDb()
    .select()
    .from(payables)
    .orderBy(asc(payables.dueDate), asc(payables.id))
    .execute();
}

type PayableRows = Awaited<ReturnType<typeof fetchPayables>>;

/** 待繳款項頁：標題與新增表單先出，清單等資料到了再顯示（Suspense 串流） */
export default async function PayablesPage() {
  const rowsPromise = fetchPayables();

  return (
    <>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-gray-950 dark:text-gray-50">
        待繳款項
      </h1>
      <p className="mt-1 max-w-[55ch] text-sm leading-7 text-gray-600 dark:text-gray-400 text-pretty">
        可以延後繳的款項（如健保費）先記在這裡，繳費前不算支出；繳了之後按「已繳」，會以繳費日產生一筆記帳支出。到了期限那一年，明細頁會提醒。
      </p>

      <form
        action={addPayable}
        className="mt-6 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
      >
        <input
          type="text"
          name="name"
          placeholder="名目（如：健保費 2026/01-06）"
          required
          className={`${INPUT_CLS} col-span-2`}
        />
        <input
          type="number"
          name="amount"
          placeholder="金額"
          step="any"
          min="0"
          required
          className={INPUT_CLS}
        />
        <select name="category" defaultValue="保險" className={INPUT_CLS}>
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
        <label className="col-span-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
          繳費期限
          <input type="date" name="dueDate" required className={`${INPUT_CLS} flex-1`} />
        </label>
        <input
          type="text"
          name="note"
          placeholder="備註（選填，如：繳費單號）"
          className={`${INPUT_CLS} col-span-2`}
        />
        <SubmitButton className="col-span-2 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:py-2 sm:text-sm">
          新增
        </SubmitButton>
      </form>

      <Suspense fallback={<BlockSkeleton className="mt-8 h-64" />}>
        <PayablesListSection rowsPromise={rowsPromise} />
      </Suspense>
    </>
  );
}

async function PayablesListSection({
  rowsPromise,
}: {
  rowsPromise: Promise<PayableRows>;
}) {
  const today = todayTaipei();
  const rows = await rowsPromise;

  const unpaid = rows.filter((row) => !row.paidOn);
  const paid = rows
    .filter((row) => row.paidOn)
    .sort((a, b) => (b.paidOn ?? "").localeCompare(a.paidOn ?? ""));
  const unpaidTotal = unpaid.reduce((sum, row) => sum + Number(row.amount), 0);

  return (
    <>
      {rows.length === 0 ? (
        <p className="mt-12 text-center text-sm leading-7 text-gray-600 dark:text-gray-400">
          目前沒有待繳款項。
        </p>
      ) : (
        <>
          {unpaid.length > 0 && (
            <section className="mt-8">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-semibold text-gray-950 dark:text-gray-50">未繳</h2>
                <span className="text-sm text-gray-600 dark:text-gray-400">
                  合計 {formatAmount(unpaidTotal)}
                </span>
              </div>
              <ul className="mt-3 space-y-2">
                {unpaid.map((row) => {
                  const status = STATUS_LABEL[payableStatus(row, today)];
                  return (
                    <li
                      key={row.id}
                      className="rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                    >
                      <div className="flex items-center gap-3">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-gray-950 dark:text-gray-50">
                            {row.name}
                          </span>
                          <span className="block text-xs text-gray-400 dark:text-gray-500">
                            期限 {row.dueDate} · {row.category}
                            {row.note && ` · ${row.note}`}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${status.cls}`}>
                          {status.text}
                        </span>
                        <span className="shrink-0 text-right text-sm font-medium text-gray-950 dark:text-gray-50">
                          {formatAmount(row.amount)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-2">
                        <form action={markPayablePaid} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={row.id} />
                          <input
                            type="date"
                            name="paidOn"
                            defaultValue={today}
                            required
                            aria-label="繳費日"
                            className={`${INPUT_CLS} py-1`}
                          />
                          <SubmitButton className="rounded-full bg-gray-950 dark:bg-emerald-400 px-3 py-1.5 text-sm font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 sm:py-1 sm:text-xs">
                            已繳
                          </SubmitButton>
                        </form>
                        <DeleteButton
                          id={row.id}
                          action={deletePayable}
                          message="確定刪除這筆待繳款項？"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {paid.length > 0 && (
            <section className="mt-8">
              <h2 className="text-base font-semibold text-gray-950 dark:text-gray-50">已繳</h2>
              <ul className="mt-3 space-y-2">
                {paid.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center gap-3 rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-gray-600 dark:text-gray-400">
                        {row.name}
                      </span>
                      <span className="block text-xs text-gray-400 dark:text-gray-500">
                        {row.paidOn} 繳 · 期限 {row.dueDate}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm text-gray-600 dark:text-gray-400">
                      {formatAmount(row.amount)}
                    </span>
                    <form action={undoPayablePaid.bind(null, row.id)}>
                      <SubmitButton className="rounded-lg px-2 py-1.5 text-sm text-gray-400 dark:text-gray-500 hover:text-amber-600 sm:py-1 sm:text-xs">
                        取消已繳
                      </SubmitButton>
                    </form>
                    <DeleteButton
                      id={row.id}
                      action={deletePayable}
                      message="確定刪除這筆紀錄？已產生的支出會保留在記帳中。"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
