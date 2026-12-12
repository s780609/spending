import { asc } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { addHolding, addLoan, deleteHolding, deleteLoan } from "@/app/actions";
import { AddPanel } from "@/app/add-panel";
import { NetWorthChart } from "@/app/asset-charts";
import { AllocationCard, NetWorthHero } from "@/app/asset-dashboard";
import { CollapsibleSection } from "@/app/collapsible-section";
import { DeleteButton } from "@/app/delete-button";
import { DividendCalendar } from "@/app/dividend-calendar";
import { HoldingLabel } from "@/app/holding-label";
import { HoldingsView } from "@/app/holdings-view";
import { PrivacyShield } from "@/app/privacy-shield";
import { PledgeExtendButton } from "@/app/pledge-extend-button";
import { PledgeExtensionAlert, type PledgeExtensionItem } from "@/app/pledge-extension-alert";
import { SharesEditor } from "@/app/shares-editor";
import { getDb } from "@/db";
import { holdings, networthSnapshots } from "@/db/schema";
import { summarizeAssets } from "@/lib/asset-dashboard";
import {
  type AssetDividends,
  fetchDividendSources,
  summarizeDividends,
} from "@/lib/asset-dividends";
import { type BalanceSheet, recordDailySnapshot } from "@/lib/balance-sheet";
import { todayTaipei } from "@/lib/dates";
import { PLEDGE_ALERT_DAYS, pledgeExtensionDeadline } from "@/lib/loan-math";

export const dynamic = "force-dynamic";

function ntd(value: number): string {
  return `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
}

const INPUT_CLS =
  "rounded-lg px-3 py-2 text-base ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-gray-950 dark:focus:ring-emerald-400 sm:text-sm";

const PILL_ACTIVE =
  "rounded-full bg-gray-950 dark:bg-emerald-400 px-2.5 py-1 text-xs font-medium text-white dark:text-gray-950";
const PILL_IDLE =
  "rounded-full px-2.5 py-1 text-xs text-gray-600 dark:text-gray-400 ring-1 ring-inset ring-gray-950/10 dark:ring-white/10 hover:bg-gray-950/5 dark:hover:bg-white/5";

function assetHref(broker?: string, symbol?: string, sort?: string): string {
  const params = new URLSearchParams();
  if (broker) params.set("broker", broker);
  if (symbol) params.set("symbol", symbol);
  if (sort) params.set("sort", sort);
  const query = params.toString();
  return query ? `/assets?${query}` : "/assets";
}

/** 區塊載入中的骨架（高度貼近實際內容，避免載完時版面大幅跳動） */
function BlockSkeleton({ className }: { className: string }) {
  return (
    <div
      className={`mt-3 animate-pulse rounded-2xl bg-gray-200/70 dark:bg-gray-700/70 ${className}`}
    />
  );
}

interface Filters {
  broker?: string;
  symbol?: string;
  sort?: string;
}

type SheetPromise = Promise<BalanceSheet>;
type DividendsPromise = Promise<AssetDividends>;

/**
 * 資產頁：外框與表單先出，各區塊各自等需要的資料、先好先顯示（Suspense 串流）。
 * - 股價／匯率／貸款（資產負債表）：總覽、配置、持股明細、貸款
 * - 配息（Yahoo＋證交所＋Nasdaq）：只需代號，與股價同時開始抓
 * - 淨值走勢：等今日快照寫入後再讀
 */
export default async function AssetsPage({
  searchParams,
}: {
  searchParams: Promise<Filters>;
}) {
  const filters = await searchParams;

  // 開頁同時計算資產負債並補記今日快照
  const sheetPromise = recordDailySnapshot();
  // 配息只需要代號：直接查持股代號就開始抓，不等股價
  const dividendSourcesPromise = getDb()
    .select({ market: holdings.market, symbol: holdings.symbol })
    .from(holdings)
    .then(fetchDividendSources);
  const dividendsPromise: DividendsPromise = Promise.all([
    sheetPromise,
    dividendSourcesPromise,
  ]).then(([sheet, sources]) =>
    summarizeDividends(sheet.holdings, sources, sheet.usdTwd, todayTaipei()),
  );
  // 沒有區塊等它時（例如沒有持股）避免未處理的 rejection；有等的區塊仍會拿到錯誤
  dividendsPromise.catch(() => {});

  return (
    <>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <Suspense fallback={null}>
          <PledgeAlertSection sheetPromise={sheetPromise} />
        </Suspense>
        <PrivacyShield
          title="資產負債表"
          headerExtra={
            <Suspense
              fallback={
                <p className="text-xs text-gray-400 dark:text-gray-500">美金匯率 …</p>
              }
            >
              <FxRate sheetPromise={sheetPromise} />
            </Suspense>
          }
        >

        <Suspense fallback={<BlockSkeleton className="h-36" />}>
          <HeroSection sheetPromise={sheetPromise} />
        </Suspense>

        <section className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10">
          <h2 className="text-sm font-medium text-gray-950 dark:text-gray-50">
            淨資產與槓桿走勢
          </h2>
          <Suspense
            fallback={
              <div className="mt-3 h-56 animate-pulse rounded-xl bg-gray-200/70 dark:bg-gray-700/70" />
            }
          >
            <NetWorthChartSection sheetPromise={sheetPromise} />
          </Suspense>
        </section>

        <Suspense fallback={<BlockSkeleton className="h-40" />}>
          <AllocationSection sheetPromise={sheetPromise} />
        </Suspense>

        {/* ===== 資產：持股 ===== */}
        <AddPanel title="持股" buttonLabel="新增持股">
        <form
          action={addHolding}
          className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10 sm:grid-cols-[6rem_1fr_8rem_8rem]"
        >
          <select name="market" className={INPUT_CLS}>
            <option value="TW">台股</option>
            <option value="US">美股</option>
          </select>
          <input
            type="text"
            name="broker"
            placeholder="券商戶頭（如：富邦）"
            required
            className={INPUT_CLS}
          />
          <input
            type="text"
            name="symbol"
            placeholder="代號（2330 / AAPL）"
            required
            className={INPUT_CLS}
          />
          <input
            type="number"
            name="shares"
            placeholder="股數"
            step="any"
            min={0}
            required
            className={INPUT_CLS}
          />
          <input
            type="text"
            name="name"
            placeholder="顯示名稱（選填，如：台積電）"
            className={`${INPUT_CLS} col-span-2 sm:col-span-3`}
          />
          <button
            type="submit"
            className="col-span-2 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:col-span-1 sm:py-2 sm:text-sm"
          >
            新增持股
          </button>
        </form>
        </AddPanel>

        <Suspense fallback={<BlockSkeleton className="h-64" />}>
          <HoldingsSection
            sheetPromise={sheetPromise}
            dividendsPromise={dividendsPromise}
            filters={filters}
          />
        </Suspense>

        <Suspense fallback={<BlockSkeleton className="h-72" />}>
          <DividendCalendarSection
            sheetPromise={sheetPromise}
            dividendsPromise={dividendsPromise}
          />
        </Suspense>

        {/* ===== 負債：貸款 ===== */}
        <AddPanel title="負債" buttonLabel="新增貸款">
        <form
          action={addLoan}
          className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10 sm:grid-cols-3"
        >
          <input
            type="text"
            name="name"
            placeholder="貸款名稱"
            required
            className={`${INPUT_CLS} col-span-2 sm:col-span-1`}
          />
          <select name="type" className={INPUT_CLS}>
            <option value="質押">質押</option>
            <option value="信貸">信貸</option>
          </select>
          <input
            type="number"
            name="principal"
            placeholder="貸款金額"
            step="any"
            min={0}
            required
            className={INPUT_CLS}
          />
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            年利率
            <input
              type="number"
              name="annualRate"
              placeholder="%"
              step="any"
              min={0}
              required
              className={`${INPUT_CLS} w-20`}
            />
            %
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            借貸日
            <input
              type="date"
              name="startDate"
              required
              className={`${INPUT_CLS} flex-1`}
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            期數
            <input
              type="number"
              name="installments"
              placeholder="信貸用"
              min={1}
              className={`${INPUT_CLS} w-20`}
            />
            月
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 sm:col-span-2">
            期限
            <input type="date" name="termEnd" className={`${INPUT_CLS} flex-1`} />
            <span className="text-xs text-gray-400 dark:text-gray-500">質押用（選填）</span>
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 sm:col-span-3">
            擔保
            <input
              type="text"
              name="collateralSymbol"
              placeholder="代號（2330）"
              className={`${INPUT_CLS} w-32`}
            />
            <input
              type="number"
              name="collateralShares"
              placeholder="股數"
              step="any"
              min={0}
              className={`${INPUT_CLS} w-28`}
            />
            <span className="text-xs text-gray-400 dark:text-gray-500">質押用，填了會算維持率</span>
          </label>
          <button
            type="submit"
            className="col-span-2 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2.5 text-base font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 sm:col-span-1 sm:py-2 sm:text-sm"
          >
            新增貸款
          </button>
        </form>
        </AddPanel>

        <Suspense fallback={<BlockSkeleton className="h-24" />}>
          <LoansSection sheetPromise={sheetPromise} />
        </Suspense>
      </PrivacyShield>
      </main>
    </>
  );
}

async function FxRate({ sheetPromise }: { sheetPromise: SheetPromise }) {
  const sheet = await sheetPromise;
  return (
    <p className="text-xs text-gray-400 dark:text-gray-500">
      美金匯率 {sheet.usdTwd ? sheet.usdTwd.toFixed(2) : "—"}
      {sheet.fxStale && "（快取）"}
    </p>
  );
}

async function HeroSection({ sheetPromise }: { sheetPromise: SheetPromise }) {
  const sheet = await sheetPromise;
  return (
        <NetWorthHero
          totalAssets={sheet.totalAssets}
          totalLiabilities={sheet.totalLiabilities}
          netWorth={sheet.netWorth}
          leverage={sheet.leverage}
        />
  );
}

async function AllocationSection({
  sheetPromise,
}: {
  sheetPromise: SheetPromise;
}) {
  const sheet = await sheetPromise;
  return <AllocationCard summary={summarizeAssets(sheet.holdings)} />;
}

async function NetWorthChartSection({
  sheetPromise,
}: {
  sheetPromise: SheetPromise;
}) {
  // 等今日快照寫入後再讀，走勢才包含今天
  await sheetPromise;
  const snapshots = await getDb()
    .select()
    .from(networthSnapshots)
    .orderBy(asc(networthSnapshots.date));
  const chartData = snapshots.map((row) => ({
    date: row.date,
    netWorth: Number(row.netWorth),
    leverage: row.leverage === null ? null : Number(row.leverage),
  }));
  return (
    <div className="sensitive">
      <NetWorthChart data={chartData} />
    </div>
  );
}

/** 質押展延期限：借貸日起每 6 個月須申請展期一次 */
function pledgeExtensionsOf(sheet: BalanceSheet, today: string) {
  return new Map(
    sheet.loans
      .filter((loan) => loan.type === "質押")
      .map((loan) => [
        loan.id,
        pledgeExtensionDeadline(loan.startDate, today, loan.extensionCount),
      ]),
  );
}

async function PledgeAlertSection({
  sheetPromise,
}: {
  sheetPromise: SheetPromise;
}) {
  const sheet = await sheetPromise;
  const today = todayTaipei();
  const pledgeExtensions = pledgeExtensionsOf(sheet, today);
  // 期限在 PLEDGE_ALERT_DAYS 天內或已超期才跳提醒，最快到期／逾期最久者排前面
  const pledgeAlertItems: PledgeExtensionItem[] = sheet.loans
    .filter((loan) => {
      const ext = pledgeExtensions.get(loan.id);
      return ext !== undefined && ext.daysRemaining <= PLEDGE_ALERT_DAYS;
    })
    .map((loan) => {
      const ext = pledgeExtensions.get(loan.id)!;
      return {
        key: String(loan.id),
        name: loan.name,
        deadline: ext.deadline,
        daysRemaining: ext.daysRemaining,
      };
    })
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
  return <PledgeExtensionAlert items={pledgeAlertItems} today={today} />;
}

async function HoldingsSection({
  sheetPromise,
  dividendsPromise,
  filters,
}: {
  sheetPromise: SheetPromise;
  dividendsPromise: DividendsPromise;
  filters: Filters;
}) {
  const sheet = await sheetPromise;
  if (sheet.holdings.length === 0) {
    return null;
  }
  const { broker: brokerParam, symbol: symbolParam, sort: sortParam } = filters;
  const sort = sortParam === "value" ? "value" : undefined;

  const brokers = [...new Set(sheet.holdings.map((h) => h.broker))];
  const brokerFilter =
    brokerParam && brokers.includes(brokerParam) ? brokerParam : undefined;
  // 代號選項只列目前券商範圍內的，換券商時不相容的代號篩選自動失效
  const brokerScoped = brokerFilter
    ? sheet.holdings.filter((h) => h.broker === brokerFilter)
    : sheet.holdings;
  const symbols = [...new Set(brokerScoped.map((h) => h.symbol))];
  const symbolFilter =
    symbolParam && symbols.includes(symbolParam) ? symbolParam : undefined;
  const filteredHoldings = symbolFilter
    ? brokerScoped.filter((h) => h.symbol === symbolFilter)
    : brokerScoped;
  // 預設排序（市場、組內市值）由 computeBalanceSheet 給；選「市值」時不分市場重排
  const visibleHoldings =
    sort === "value"
      ? [...filteredHoldings].sort((a, b) => b.valueTwd - a.valueTwd)
      : filteredHoldings;
  const visibleValue = visibleHoldings.reduce((sum, h) => sum + h.valueTwd, 0);

  return (
    <HoldingsView
      // 有篩選／排序參數時只對明細有意義，預設落在明細
      defaultView={brokerFilter || symbolFilter || sort ? "detail" : "summary"}
      summary={
        // 彙總表要等配息資料；明細不用等，股價到了就能看
        <Suspense fallback={<BlockSkeleton className="h-56" />}>
          <DividendSummary dividendsPromise={dividendsPromise} />
        </Suspense>
      }
      detail={
              <>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="w-8 text-xs text-gray-400 dark:text-gray-500">券商</span>
                  <Link
                    href={assetHref(undefined, symbolFilter, sort)}
                    className={!brokerFilter ? PILL_ACTIVE : PILL_IDLE}
                  >
                    全部
                  </Link>
                  {brokers.map((broker) => (
                    <Link
                      key={broker}
                      href={assetHref(
                        brokerFilter === broker ? undefined : broker,
                        symbolFilter,
                        sort,
                      )}
                      className={brokerFilter === broker ? PILL_ACTIVE : PILL_IDLE}
                    >
                      {broker}
                    </Link>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="w-8 text-xs text-gray-400 dark:text-gray-500">代號</span>
                  <Link
                    href={assetHref(brokerFilter, undefined, sort)}
                    className={!symbolFilter ? PILL_ACTIVE : PILL_IDLE}
                  >
                    全部
                  </Link>
                  {symbols.map((symbol) => (
                    <Link
                      key={symbol}
                      href={assetHref(
                        brokerFilter,
                        symbolFilter === symbol ? undefined : symbol,
                        sort,
                      )}
                      className={`font-mono ${
                        symbolFilter === symbol ? PILL_ACTIVE : PILL_IDLE
                      }`}
                    >
                      {symbol}
                    </Link>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="w-8 text-xs text-gray-400 dark:text-gray-500">排序</span>
                  <Link
                    href={assetHref(brokerFilter, symbolFilter)}
                    className={!sort ? PILL_ACTIVE : PILL_IDLE}
                  >
                    市場
                  </Link>
                  <Link
                    href={assetHref(brokerFilter, symbolFilter, "value")}
                    className={sort === "value" ? PILL_ACTIVE : PILL_IDLE}
                  >
                    市值
                  </Link>
                </div>
                {(brokerFilter || symbolFilter) && visibleHoldings.length > 0 && (
                  <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
                    篩選結果：{visibleHoldings.length} 筆，市值{" "}
                    <span className="sensitive font-medium text-gray-950 dark:text-gray-50">{ntd(visibleValue)}</span>
                  </p>
                )}

                {visibleHoldings.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {visibleHoldings.map((h) => (
                      <li
                        key={h.id}
                        className="rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                      >
                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                          {/* 手機第一行：市場＋名稱；桌面攤平成單行（sm:contents + order） */}
                          <div className="flex min-w-0 items-center gap-3 sm:contents">
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-xs ring-1 ring-inset sm:order-1 ${
                                h.market === "TW"
                                  ? "bg-red-50 dark:bg-red-950/20 text-red-700 ring-red-600/20"
                                  : "bg-blue-50 text-blue-700 ring-blue-600/20"
                              }`}
                            >
                              {h.market === "TW" ? "台" : "美"}
                            </span>
                            <HoldingLabel
                              name={h.name}
                              symbol={h.symbol}
                              broker={h.broker}
                              priceText={`${h.price.toLocaleString("zh-TW")}${
                                h.market === "US" ? " USD" : ""
                              }${h.priceStale ? "（快取）" : ""}`}
                            />
                          </div>
                          {/* 手機第二行：股數＋市值＋刪除 */}
                          <div className="flex items-center gap-2 sm:contents">
                            <span className="sensitive flex items-center gap-1.5 sm:order-3">
                              <span className="text-xs text-gray-400 dark:text-gray-500 sm:hidden">
                                股數
                              </span>
                              <SharesEditor id={h.id} shares={h.shares} />
                            </span>
                            <span className="sensitive ml-auto shrink-0 text-right text-base font-semibold text-gray-950 dark:text-gray-50 sm:order-4 sm:ml-0 sm:w-28 sm:text-sm sm:font-medium">
                              {ntd(h.valueTwd)}
                            </span>
                            <span className="sm:order-5">
                              <DeleteButton
                                id={h.id}
                                action={deleteHolding}
                                message={`確定刪除「${h.broker} ${
                                  h.name ? `${h.name}（${h.symbol}）` : h.symbol
                                }」這筆持股？`}
                              />
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
      }
    />
  );
}

async function DividendSummary({
  dividendsPromise,
}: {
  dividendsPromise: DividendsPromise;
}) {
  const dividends = await dividendsPromise;
  return (
              <section className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10">
                <p className="text-xs text-gray-400 dark:text-gray-500 text-pretty">年配息以近 12 個月實際配息估算，已公告的新一期配息會取代去年同期（標「新」）；美股預估年股利已扣 30% 預扣稅；台股單筆滿 2 萬已扣 2.11% 二代健保</p>
                {/* 桌面表頭；手機每列自帶標籤 */}
                <div className="mt-2 hidden text-xs text-gray-400 dark:text-gray-500 sm:grid sm:grid-cols-[1fr_5rem_7rem_6rem_7rem] sm:items-center sm:gap-3">
                  <span>名稱</span>
                  <span className="text-right">股數</span>
                  <span className="text-right">市值</span>
                  <span className="text-right">每股配息</span>
                  <span className="text-right">預估年股利</span>
                </div>
                <ul className="mt-1 divide-y divide-gray-950/5">
                  {dividends.symbolSummary.map((s) => (
                    <li key={s.symbol} className="py-2.5 sm:grid sm:grid-cols-[1fr_5rem_7rem_6rem_7rem] sm:items-center sm:gap-3">
                      {/* 手機第一行：市場＋名稱＋股數；桌面拆成兩個欄位（sm:contents） */}
                      <div className="flex items-center gap-3 sm:contents">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-xs ring-1 ring-inset ${
                              s.market === "TW"
                                ? "bg-red-50 dark:bg-red-950/20 text-red-700 ring-red-600/20"
                                : "bg-blue-50 text-blue-700 ring-blue-600/20"
                            }`}
                          >
                            {s.market === "TW" ? "台" : "美"}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm text-gray-950 dark:text-gray-50">
                            {s.name || s.symbol}
                            <span className="ml-1 font-mono text-xs text-gray-400 dark:text-gray-500">
                              {s.symbol}
                            </span>
                          </span>
                        </div>
                        <span className="sensitive shrink-0 text-sm font-medium text-gray-950 dark:text-gray-50 sm:text-right">
                          {s.totalShares.toLocaleString("zh-TW")} 股
                        </span>
                      </div>
                      {/* 手機第二行：市值／配息／年股利串成一行；桌面各自成欄 */}
                      <p className="sensitive mt-1 text-xs text-gray-400 dark:text-gray-500 sm:contents">
                        <span className="sm:text-right sm:text-sm sm:text-gray-950 sm:dark:text-gray-50">
                          <span className="sm:hidden">市值 </span>
                          {ntd(s.valueTwd)}
                        </span>
                        <span className="sm:hidden"> · </span>
                        <span className="sm:text-right">
                          <span className="sm:hidden">每股配息 </span>
                          {s.dividendPerShare === null
                            ? "—"
                            : `${s.dividendPerShare.toFixed(2)}${
                                s.market === "US" ? " USD" : " 元"
                              }`}
                          {s.dividendIncludesAnnounced && (
                            <span
                              title="含已公告的最新一期配息"
                              className="ml-1 rounded bg-emerald-50 px-1 text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/30 dark:text-emerald-400"
                            >
                              新
                            </span>
                          )}
                        </span>
                        <span className="sm:hidden"> · </span>
                        <span className="sm:text-right">
                          <span className="sm:hidden">預估年現金股利 </span>
                          <span className="font-medium text-gray-950 dark:text-gray-50">
                            {s.dividendTwd === null ? "—" : ntd(s.dividendTwd)}
                          </span>
                        </span>
                      </p>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 border-t border-gray-950/10 dark:border-white/10 pt-2 text-right text-xs text-gray-600 dark:text-gray-400">
                  預估年現金股利合計
                  {dividends.incomplete && "（部分代號抓不到配息）"}{" "}
                  <span className="sensitive text-sm font-semibold text-gray-950 dark:text-gray-50">
                    {ntd(dividends.totalDividendTwd)}
                  </span>
                </p>
              </section>
  );
}

async function DividendCalendarSection({
  sheetPromise,
  dividendsPromise,
}: {
  sheetPromise: SheetPromise;
  dividendsPromise: DividendsPromise;
}) {
  const sheet = await sheetPromise;
  if (sheet.holdings.length === 0) {
    return null;
  }
  const dividends = await dividendsPromise;
  return (
    <DividendCalendar
      months={dividends.monthly}
      incomplete={dividends.incomplete}
      announcementsUnavailable={dividends.announcementsUnavailable}
    />
  );
}

async function LoansSection({ sheetPromise }: { sheetPromise: SheetPromise }) {
  const sheet = await sheetPromise;
  if (sheet.loans.length === 0) {
    return null;
  }
  const pledgeExtensions = pledgeExtensionsOf(sheet, todayTaipei());
  return (
          <CollapsibleSection title="貸款明細">
            <ul className="mt-3 space-y-2">
              {sheet.loans.map((loan) => (
                <li
                  key={loan.id}
                  className="rounded-xl bg-white dark:bg-gray-900 px-4 py-3 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                >
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                    {/* 手機第一行：類型＋名稱；桌面攤平成單行 */}
                    <div className="flex min-w-0 items-center gap-3 sm:contents">
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs ring-1 ring-inset sm:order-1 ${
                          loan.type === "信貸"
                            ? "bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 ring-amber-600/20"
                            : "bg-violet-50 text-violet-700 ring-violet-600/20"
                        }`}
                      >
                        {loan.type}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm text-gray-950 dark:text-gray-50 sm:order-2">
                        {loan.name}
                      </span>
                    </div>
                    {/* 手機第二行：餘額＋刪除 */}
                    <div className="flex items-center gap-3 sm:contents">
                      <span className="sensitive shrink-0 text-base font-semibold text-gray-950 dark:text-gray-50 sm:order-3 sm:text-right sm:text-sm sm:font-medium">
                        {ntd(loan.liability)}
                      </span>
                      <span className="ml-auto sm:order-4 sm:ml-0">
                        <DeleteButton
                          id={loan.id}
                          action={deleteLoan}
                          message={`確定刪除「${loan.name}」這筆貸款？`}
                        />
                      </span>
                    </div>
                  </div>
                  <p className="sensitive mt-1 text-xs leading-5 text-gray-400 dark:text-gray-500">
                    本金 {ntd(loan.principal)} · 年利率 {loan.annualRate}% ·{" "}
                    {loan.startDate} 起
                    {loan.type === "信貸" && loan.installments !== null && (
                      <>
                        {" "}
                        · {loan.paymentsMade}/{loan.installments} 期 · 月付{" "}
                        {ntd(loan.monthlyPayment ?? 0)} · 已付利息{" "}
                        {ntd(loan.interest)}
                      </>
                    )}
                    {loan.type === "質押" && (
                      <>
                        {" "}
                        · 累計利息 {ntd(loan.interest)}
                        {loan.termEnd && ` · 期限至 ${loan.termEnd}`}
                        {pledgeExtensions.has(loan.id) &&
                          (() => {
                            const ext = pledgeExtensions.get(loan.id)!;
                            return (
                              <>
                                {" "}
                                · 展期期限{" "}
                                <span
                                  className={
                                    ext.daysRemaining < 0
                                      ? "font-semibold text-red-600"
                                      : ext.daysRemaining <= 30
                                        ? "font-semibold text-amber-600"
                                        : ""
                                  }
                                >
                                  {ext.deadline}（
                                  {ext.daysRemaining < 0
                                    ? `已超期 ${-ext.daysRemaining} 天`
                                    : `剩 ${ext.daysRemaining} 天`}
                                  ）
                                </span>
                              </>
                            );
                          })()}
                        {loan.collateralSymbol && loan.collateralShares !== null && (
                          <>
                            {" "}
                            · 擔保 {loan.collateralSymbol} ×
                            {loan.collateralShares.toLocaleString("zh-TW")}
                            {loan.collateralValue !== null && (
                              <> 市值 {ntd(loan.collateralValue)}</>
                            )}
                            {loan.maintenanceRatio !== null && (
                              <>
                                {" "}
                                · 維持率{" "}
                                <span
                                  className={
                                    loan.maintenanceRatio < 130
                                      ? "font-semibold text-red-600"
                                      : loan.maintenanceRatio < 167
                                        ? "font-semibold text-amber-600"
                                        : "font-medium text-green-600 dark:text-emerald-400"
                                  }
                                >
                                  {Math.round(loan.maintenanceRatio)}%
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </p>
                  {loan.type === "質押" && (
                    <div className="mt-2 flex items-center gap-2">
                      <PledgeExtendButton
                        id={loan.id}
                        extensionCount={loan.extensionCount}
                      />
                      {loan.extensionCount > 0 && (
                        <span className="text-xs text-gray-400 dark:text-gray-500">
                          已展延 {loan.extensionCount} 次
                        </span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CollapsibleSection>
  );
}
