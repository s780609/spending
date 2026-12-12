import type { HoldingView } from "./balance-sheet";
import {
  type AnnouncedDividend,
  fetchAnnouncedDividends,
  fetchTwseExDividendSchedule,
} from "./dividend-announcements";
import {
  dividendTwd,
  estimateAnnualDividends,
  type MonthlyDividend,
  projectMonthlyDividends,
} from "./dividend-schedule";
import { type DividendHistory, fetchDividendHistory } from "./prices";

/** 單一代號的配息資料：近 12 個月紀錄（Yahoo）與已公告配息；抓不到為 null */
export interface DividendSourceData {
  history: DividendHistory | null;
  announced: AnnouncedDividend[] | null;
}

function sourceKey(market: string, symbol: string): string {
  return `${market}:${symbol}`;
}

/**
 * 抓各代號的配息紀錄與已公告配息（重複代號只抓一次）。
 * 只需要代號，不必等股價，資產頁可與股價同時開始抓。
 */
export async function fetchDividendSources(
  holdings: readonly { market: string; symbol: string }[],
): Promise<Map<string, DividendSourceData>> {
  const unique = new Map<string, { market: string; symbol: string }>();
  for (const h of holdings) {
    unique.set(sourceKey(h.market, h.symbol), h);
  }
  const list = [...unique.values()];
  // 證交所預告表一次抓全市場，各台股代號共用
  const twseSchedule = list.some((h) => h.market === "TW")
    ? fetchTwseExDividendSchedule()
    : Promise.resolve(null);
  const results = await Promise.all(
    list.map(async (h) => {
      const [history, announced] = await Promise.all([
        fetchDividendHistory(h.market, h.symbol),
        fetchAnnouncedDividends(h.market, h.symbol, twseSchedule),
      ]);
      return [sourceKey(h.market, h.symbol), { history, announced }] as const;
    }),
  );
  return new Map(results);
}

export interface SymbolDividendSummary {
  symbol: string;
  market: string;
  name: string | null;
  totalShares: number;
  valueTwd: number;
  /** 每股年配息；抓不到紀錄為 null */
  dividendPerShare: number | null;
  /** 含已公告的新一期配息 */
  dividendIncludesAnnounced: boolean;
  /** 預估年股利（台幣、扣稅與二代健保後）；抓不到紀錄為 null */
  dividendTwd: number | null;
}

export interface AssetDividends {
  symbolSummary: SymbolDividendSummary[];
  totalDividendTwd: number;
  /** 有代號抓不到配息紀錄 */
  incomplete: boolean;
  /** 有代號抓不到最新公告（只能用紀錄推估） */
  announcementsUnavailable: boolean;
  monthly: MonthlyDividend[];
}

/** 依代號彙總持股（不分券商），算年股利估計與各月入帳 */
export function summarizeDividends(
  holdings: readonly HoldingView[],
  sources: ReadonlyMap<string, DividendSourceData>,
  usdTwd: number,
  today: string,
): AssetDividends {
  const groups = new Map<
    string,
    {
      symbol: string;
      market: string;
      name: string | null;
      totalShares: number;
      valueTwd: number;
    }
  >();
  for (const h of holdings) {
    const group = groups.get(h.symbol);
    if (group) {
      group.totalShares += h.shares;
      group.valueTwd += h.valueTwd;
      if (!group.name && h.name) group.name = h.name;
    } else {
      groups.set(h.symbol, {
        symbol: h.symbol,
        market: h.market,
        name: h.name,
        totalShares: h.shares,
        valueTwd: h.valueTwd,
      });
    }
  }
  const list = [...groups.values()];
  const data = list.map(
    (g) =>
      sources.get(sourceKey(g.market, g.symbol)) ?? {
        history: null,
        announced: null,
      },
  );

  const symbolSummary: SymbolDividendSummary[] = list.map((g, i) => {
    const { history, announced } = data[i];
    // 近 12 個月實際配息為底，已公告的新一期取代去年同期；抓不到公告就只用紀錄推估
    const annual =
      history === null
        ? null
        : estimateAnnualDividends(history.events, announced ?? [], today);
    return {
      ...g,
      dividendPerShare: annual === null ? null : annual.perShare,
      dividendIncludesAnnounced: annual?.includesAnnounced ?? false,
      // 逐期換算實際入帳金額再加總：美股扣 30% 預扣稅；
      // 台股二代健保以「單筆」滿 2 萬判斷，不能用年配息總額算
      dividendTwd:
        annual === null
          ? null
          : annual.events.reduce(
              (sum, event) =>
                sum + dividendTwd(g.totalShares, event.amount, g.market, usdTwd),
              0,
            ),
    };
  });

  // 各月入帳：已除息紀錄＋已公告配息，其餘依近 12 個月紀錄往後推一年
  const monthly = projectMonthlyDividends(
    list.flatMap((g, i) => {
      const { history } = data[i];
      const announced = data[i].announced ?? [];
      return history || announced.length > 0
        ? [
            {
              symbol: g.symbol,
              name: g.name,
              market: g.market,
              shares: g.totalShares,
              isEtf: history?.isEtf ?? false,
              events: history?.events ?? [],
              announced,
            },
          ]
        : [];
    }),
    today,
    usdTwd,
  );

  return {
    symbolSummary,
    totalDividendTwd: symbolSummary.reduce(
      (sum, s) => sum + (s.dividendTwd ?? 0),
      0,
    ),
    incomplete: symbolSummary.some((s) => s.dividendTwd === null),
    announcementsUnavailable: data.some((d) => d.announced === null),
    monthly,
  };
}
