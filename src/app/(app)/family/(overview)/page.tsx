import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNotNull,
  lt,
  notInArray,
  notLike,
  sql,
} from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import {
  updateFamilyCardCategory,
  updateFamilyTransactionCategory,
} from "@/app/actions";
import { AddPanel } from "@/app/add-panel";
import { CategorySelect } from "@/app/category-select";
import { FamilyChartsPanel } from "@/app/family-charts-panel";
import { FamilyImportForm } from "@/app/family-import-form";
import { MonthPicker } from "@/app/month-picker";
import { getDb } from "@/db";
import {
  familyCardStatements,
  familyCardTransactions,
  familyStatements,
  familyTransactions,
} from "@/db/schema";
import { shiftMonth, todayTaipei } from "@/lib/dates";
import { FAMILY_CATEGORIES, familyCompleteMonths } from "@/lib/family-category";

export const dynamic = "force-dynamic";

function fmt(value: string | number): string {
  return Math.round(Number(value)).toLocaleString("zh-TW");
}

/** 區塊載入中的骨架（高度貼近實際內容，避免載完時版面大幅跳動） */
function BlockSkeleton({ className }: { className: string }) {
  return (
    <div
      className={`mt-3 animate-pulse rounded-2xl bg-gray-200/70 dark:bg-gray-700/70 ${className}`}
    />
  );
}

/** 最新一期帳戶對帳單（沒指定月份時的預設月份＋目前存款） */
async function queryLatest() {
  const [latest] = await getDb()
    .select()
    .from(familyStatements)
    .orderBy(desc(familyStatements.month))
    .limit(1);
  return latest;
}

async function queryBankTxs(month: string) {
  return getDb()
    .select()
    .from(familyTransactions)
    .where(
      and(
        gte(familyTransactions.date, `${month}-01`),
        lt(familyTransactions.date, `${shiftMonth(month, 1)}-01`),
      ),
    )
    .orderBy(asc(familyTransactions.date), asc(familyTransactions.id));
}

async function queryCardStatement(month: string) {
  const [cardStatement] = await getDb()
    .select()
    .from(familyCardStatements)
    .where(eq(familyCardStatements.month, month));
  return cardStatement;
}

async function queryCardTxs(month: string) {
  return getDb()
    .select()
    .from(familyCardTransactions)
    .where(
      and(
        gte(familyCardTransactions.purchaseDate, `${month}-01`),
        lt(familyCardTransactions.purchaseDate, `${shiftMonth(month, 1)}-01`),
      ),
    )
    .orderBy(
      asc(familyCardTransactions.purchaseDate),
      asc(familyCardTransactions.id),
    );
}

// 走勢圖、年累計與月均只算帳戶與信用卡都已匯入的月份，避免尚未匯入的月份顯得偏低
async function queryCompleteMonths() {
  const db = getDb();
  const [bankMonths, cardMonths] = await Promise.all([
    db.select({ month: familyStatements.month }).from(familyStatements),
    db.select({ month: familyCardStatements.month }).from(familyCardStatements),
  ]);
  return familyCompleteMonths(
    bankMonths.map((row) => row.month),
    cardMonths.map((row) => row.month),
  );
}

// 圖表用：每月 × 分類支出加總。
// 帳戶＝帳戶實際流出（含卡費，僅排除內部轉帳）；信用卡＝卡單消費；
// 「合併」由前端再過濾：帳戶排除內部轉帳/利息/卡費/未分類/其他、信用卡排除卡費
async function queryBankByMonthCat() {
  const bankMonthExpr = sql<string>`to_char(${familyTransactions.date}, 'YYYY-MM')`;
  return getDb()
    .select({
      month: bankMonthExpr,
      category: familyTransactions.category,
      total: sql<number>`sum(${familyTransactions.withdrawal})::float`,
    })
    .from(familyTransactions)
    .where(
      and(
        isNotNull(familyTransactions.withdrawal),
        notInArray(familyTransactions.category, ["內部轉帳"]),
      ),
    )
    .groupBy(bankMonthExpr, familyTransactions.category);
}

// 卡單依實際消費日歸月，只排除「自動轉帳扣繳」繳款列，退款以負數淨掉
async function queryCardByMonthCat() {
  return getDb()
    .select({
      month: sql<string>`to_char(${familyCardTransactions.purchaseDate}, 'YYYY-MM')`,
      category: familyCardTransactions.category,
      total: sql<number>`sum(${familyCardTransactions.amount})::float`,
    })
    .from(familyCardTransactions)
    .where(notLike(familyCardTransactions.description, "%自動轉帳扣繳%"))
    .groupBy(
      sql`to_char(${familyCardTransactions.purchaseDate}, 'YYYY-MM')`,
      familyCardTransactions.category,
    );
}

// 查詢函式都是 async：drizzle 的查詢物件每次 then 都會重跑，包成 Promise 才能讓多個區塊共用同一次查詢
type LatestPromise = ReturnType<typeof queryLatest>;
type MonthPromise = Promise<string>;
type BankTxsPromise = ReturnType<typeof queryBankTxs>;
type CardStatementPromise = ReturnType<typeof queryCardStatement>;
type CardTxsPromise = ReturnType<typeof queryCardTxs>;
type CompleteMonthsPromise = ReturnType<typeof queryCompleteMonths>;
type BankByMonthCatPromise = ReturnType<typeof queryBankByMonthCat>;
type CardByMonthCatPromise = ReturnType<typeof queryCardByMonthCat>;

/**
 * 家庭總覽：外框與匯入表單先出，各區塊各自等需要的資料、先好先顯示（Suspense 串流）。
 * - 月份：網址有指定就直接用，否則等最新對帳單決定
 * - 當月帳戶／信用卡明細、卡單：等月份決定後才查
 * - 每月 × 分類加總、已匯入月份：不需月份，開頁就同時開始查
 */
export default async function FamilyPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParam } = await searchParams;

  const latestPromise = queryLatest();
  const monthPromise: MonthPromise = /^\d{4}-\d{2}$/.test(monthParam ?? "")
    ? Promise.resolve(monthParam as string)
    : latestPromise.then((latest) => latest?.month ?? todayTaipei().slice(0, 7));
  // 當月資料要等月份決定；其餘與月份無關的查詢開頁就同時開始
  const bankTxsPromise = monthPromise.then(queryBankTxs);
  const cardStatementPromise = monthPromise.then(queryCardStatement);
  const cardTxsPromise = monthPromise.then(queryCardTxs);
  const completeMonthsPromise = queryCompleteMonths();
  const bankByMonthCatPromise = queryBankByMonthCat();
  const cardByMonthCatPromise = queryCardByMonthCat();
  // 圖表區塊在沒有支出資料時會提早返回，避免其餘查詢出錯時成為未處理的 rejection
  for (const promise of [
    latestPromise,
    cardStatementPromise,
    completeMonthsPromise,
  ]) {
    promise.catch(() => {});
  }

  return (
    <>
        <Suspense
          fallback={
            <div className="mt-5 h-8 w-56 animate-pulse rounded-full bg-gray-200/70 dark:bg-gray-700/70" />
          }
        >
          <MonthNav monthPromise={monthPromise} />
        </Suspense>

        <Suspense
          fallback={
            <>
              <BlockSkeleton className="h-40" />
              <BlockSkeleton className="h-72" />
              <BlockSkeleton className="h-80" />
            </>
          }
        >
          <ChartsSection
            latestPromise={latestPromise}
            monthPromise={monthPromise}
            cardStatementPromise={cardStatementPromise}
            completeMonthsPromise={completeMonthsPromise}
            bankByMonthCatPromise={bankByMonthCatPromise}
            cardByMonthCatPromise={cardByMonthCatPromise}
          />
        </Suspense>

        <AddPanel title="帳單" buttonLabel="匯入帳單 PDF">
          <FamilyImportForm />
        </AddPanel>

        {/* ===== 帳戶往來明細 ===== */}
        <details className="group mt-8">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-bold tracking-tight text-gray-950 dark:text-gray-50 [&::-webkit-details-marker]:hidden">
            <svg
              className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500 transition-transform group-open:rotate-90"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M7 5l6 5-6 5z" />
            </svg>
            帳戶明細
          </summary>
        <Suspense fallback={<BlockSkeleton className="h-64" />}>
          <BankTxList monthPromise={monthPromise} bankTxsPromise={bankTxsPromise} />
        </Suspense>
        </details>

        {/* ===== 信用卡消費明細 ===== */}
        <details className="group mt-8">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-bold tracking-tight text-gray-950 dark:text-gray-50 [&::-webkit-details-marker]:hidden">
            <svg
              className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500 transition-transform group-open:rotate-90"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M7 5l6 5-6 5z" />
            </svg>
            信用卡明細
            <Suspense fallback={null}>
              <CardSpendTotal cardTxsPromise={cardTxsPromise} />
            </Suspense>
          </summary>
        <Suspense fallback={<BlockSkeleton className="h-64" />}>
          <CardTxList monthPromise={monthPromise} cardTxsPromise={cardTxsPromise} />
        </Suspense>
        </details>
    </>
  );
}

async function MonthNav({ monthPromise }: { monthPromise: MonthPromise }) {
  const month = await monthPromise;
  return (
    <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-2">
        <Link
          href={`/family?month=${shiftMonth(month, -1)}`}
          className="rounded-full px-2 py-1 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-950/5 dark:hover:bg-white/5"
          aria-label="上個月"
        >
          ←
        </Link>
        <MonthPicker month={month} basePath="/family" />
        <Link
          href={`/family?month=${shiftMonth(month, 1)}`}
          className="rounded-full px-2 py-1 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-950/5 dark:hover:bg-white/5"
          aria-label="下個月"
        >
          →
        </Link>
      </div>
    </div>
  );
}

async function ChartsSection({
  latestPromise,
  monthPromise,
  cardStatementPromise,
  completeMonthsPromise,
  bankByMonthCatPromise,
  cardByMonthCatPromise,
}: {
  latestPromise: LatestPromise;
  monthPromise: MonthPromise;
  cardStatementPromise: CardStatementPromise;
  completeMonthsPromise: CompleteMonthsPromise;
  bankByMonthCatPromise: BankByMonthCatPromise;
  cardByMonthCatPromise: CardByMonthCatPromise;
}) {
  const [bankByMonthCat, cardByMonthCat] = await Promise.all([
    bankByMonthCatPromise,
    cardByMonthCatPromise,
  ]);
  if (bankByMonthCat.length === 0 && cardByMonthCat.length === 0) {
    return null;
  }
  const [latest, month, cardStatement, completeMonths] = await Promise.all([
    latestPromise,
    monthPromise,
    cardStatementPromise,
    completeMonthsPromise,
  ]);
  return (
    <FamilyChartsPanel
      bank={bankByMonthCat}
      card={cardByMonthCat}
      month={month}
      completeMonths={completeMonths}
      balance={
        latest
          ? { amount: Number(latest.totalBalance), month: latest.month }
          : null
      }
      cardNewCharges={
        cardStatement ? Number(cardStatement.newCharges) : null
      }
    />
  );
}

async function BankTxList({
  monthPromise,
  bankTxsPromise,
}: {
  monthPromise: MonthPromise;
  bankTxsPromise: BankTxsPromise;
}) {
  const [month, bankTxs] = await Promise.all([monthPromise, bankTxsPromise]);
  return (
    <>
      {bankTxs.length === 0 ? (
        <p className="mt-4 text-sm leading-7 text-gray-600 dark:text-gray-400">
          {month} 沒有帳戶明細，上傳該月的綜合對帳單即可匯入。
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {bankTxs.map((tx) => (
            <li
              key={tx.id}
              className="rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
            >
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 items-center gap-3 sm:contents">
                  <span className="min-w-0 flex-1 sm:order-2">
                    <span className="block truncate text-sm text-gray-950 dark:text-gray-50">
                      {tx.description}
                    </span>
                    {tx.note && (
                      <span className="block truncate text-xs text-gray-400 dark:text-gray-500">
                        {tx.note}
                      </span>
                    )}
                  </span>
                  <span
                    className={`shrink-0 text-right text-base font-semibold sm:order-4 sm:w-24 sm:text-sm sm:font-medium ${
                      tx.deposit !== null ? "text-green-600 dark:text-emerald-400" : "text-gray-950 dark:text-gray-50"
                    }`}
                  >
                    {tx.deposit !== null
                      ? `+${fmt(tx.deposit)}`
                      : `-${fmt(tx.withdrawal ?? 0)}`}
                  </span>
                </div>
                <div className="flex items-center gap-3 sm:contents">
                  <span className="shrink-0 font-mono text-xs text-gray-600 dark:text-gray-400 sm:order-1 sm:w-12">
                    {tx.date.slice(5).replace("-", "/")}
                  </span>
                  <span className="sm:order-3">
                    <CategorySelect
                      id={tx.id}
                      value={tx.category}
                      action={updateFamilyTransactionCategory}
                      options={FAMILY_CATEGORIES}
                    />
                  </span>
                  <span className="ml-auto text-xs text-gray-400 dark:text-gray-500 sm:order-5 sm:ml-0 sm:w-20 sm:text-right">
                    餘額 {fmt(tx.balance)}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function CardSpendTotal({ cardTxsPromise }: { cardTxsPromise: CardTxsPromise }) {
  const cardTxs = await cardTxsPromise;
  if (cardTxs.length === 0) {
    return null;
  }
  // 消費合計＝淨額（含退款負數），只排除「自動轉帳扣繳」繳款列
  const cardSpend = cardTxs.reduce(
    (s, t) =>
      t.description.includes("自動轉帳扣繳") ? s : s + Number(t.amount),
    0,
  );
  return (
    <span className="ml-2 text-sm font-normal text-gray-600 dark:text-gray-400">
      消費合計 NT$ {fmt(cardSpend)}
    </span>
  );
}

async function CardTxList({
  monthPromise,
  cardTxsPromise,
}: {
  monthPromise: MonthPromise;
  cardTxsPromise: CardTxsPromise;
}) {
  const [month, cardTxs] = await Promise.all([monthPromise, cardTxsPromise]);
  return (
    <>
      {cardTxs.length === 0 ? (
        <p className="mt-4 text-sm leading-7 text-gray-600 dark:text-gray-400">
          {month} 沒有信用卡明細，上傳包含該月消費的信用卡電子帳單即可匯入。
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {cardTxs.map((tx) => (
            <li
              key={tx.id}
              className="rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
            >
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 items-center gap-3 sm:contents">
                  <span className="min-w-0 flex-1 sm:order-2">
                    <span className="block truncate text-sm text-gray-950 dark:text-gray-50">
                      {tx.description}
                    </span>
                    {tx.note && (
                      <span className="block truncate text-xs text-gray-400 dark:text-gray-500">
                        {tx.note}
                      </span>
                    )}
                  </span>
                  <span
                    className={`shrink-0 text-right text-base font-semibold sm:order-4 sm:w-24 sm:text-sm sm:font-medium ${
                      Number(tx.amount) < 0
                        ? "text-green-600 dark:text-emerald-400"
                        : "text-gray-950 dark:text-gray-50"
                    }`}
                  >
                    {fmt(tx.amount)}
                  </span>
                </div>
                <div className="flex items-center gap-3 sm:contents">
                  <span className="shrink-0 font-mono text-xs text-gray-600 dark:text-gray-400 sm:order-1 sm:w-12">
                    {tx.purchaseDate.slice(5).replace("-", "/")}
                  </span>
                  <span className="sm:order-3">
                    <CategorySelect
                      id={tx.id}
                      value={tx.category}
                      action={updateFamilyCardCategory}
                      options={FAMILY_CATEGORIES}
                    />
                  </span>
                  {tx.cardLast4 && (
                    <span className="ml-auto rounded-full bg-gray-950/[0.025] dark:bg-white/[0.025] px-2 py-0.5 font-mono text-xs text-gray-600 dark:text-gray-400 ring-1 ring-inset ring-gray-950/5 dark:ring-white/5 sm:order-5 sm:ml-0">
                      {tx.cardLast4}
                    </span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
