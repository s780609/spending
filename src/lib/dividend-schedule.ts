import { shiftMonth } from "./dates";
import type { AnnouncedDividend } from "./dividend-announcements";
import type { DividendEvent } from "./prices";

/**
 * 除息日到發放日的估計天數（Yahoo 只給除息日，發放日依慣例推估）：
 * 台股約 3–4 週（台積電 28、聯發科 24、006208 23、0050 20 天）；
 * 美股 ETF 約 2–5 天（VOO、QQQ）；美股個股約 3 週（MSFT、NVDA）。
 */
const PAY_LAG_DAYS = { TW: 24, US_ETF: 4, US_STOCK: 21 } as const;

/** 推估的除息日與實際除息日相差在此天數內，視為同一期配息（避免重複計入） */
const SAME_PAYOUT_DAYS = 20;

/** 不同來源（Yahoo／證交所／Nasdaq）的除息日相差在此天數內，視為同一筆配息（時區、資料延遲） */
const SAME_EVENT_DAYS = 7;

/** 已公告配息除息日早於今天此天數以上者不採用（應已出現在近 12 個月紀錄） */
const ANNOUNCED_LOOKBACK_DAYS = 45;

/** 美股股利預扣稅率（台灣居民適用 30%） */
export const US_WITHHOLDING_RATE = 0.3;

/** 二代健保補充保費：國內股利單筆滿 2 萬元，全額扣 2.11% */
export const NHI_SUPPLEMENT_RATE = 0.0211;
export const NHI_SUPPLEMENT_THRESHOLD = 20_000;

/**
 * 單筆股利換算台幣入帳金額：美股以匯率換算並扣除 30% 預扣稅；
 * 台股單筆滿 2 萬元扣 2.11% 二代健保補充保費（保費四捨五入至元）。
 */
export function dividendTwd(
  shares: number,
  perShare: number,
  market: string,
  usdTwd: number,
): number {
  if (market === "US") {
    return Math.round(shares * perShare * usdTwd * (1 - US_WITHHOLDING_RATE));
  }
  const gross = Math.round(shares * perShare);
  return gross >= NHI_SUPPLEMENT_THRESHOLD
    ? gross - Math.round(gross * NHI_SUPPLEMENT_RATE)
    : gross;
}

/** 一年配息達此次數（季配以上）時，推估金額用最近一期；否則用去年同期 */
const FREQUENT_PAYOUTS = 4;

export interface DividendHolding {
  symbol: string;
  name: string | null;
  market: string;
  shares: number;
  isEtf: boolean;
  /** 近 12 個月配息紀錄，由舊到新 */
  events: DividendEvent[];
  /** 已公告配息（證交所預告表／Nasdaq），優先於推估；沒有或抓不到可省略 */
  announced?: readonly AnnouncedDividend[];
}

/**
 * 配息資料來源：
 * - exDividend：已除息（實際紀錄）
 * - announced：已公告、尚未除息
 * - estimated：依去年同期推估
 */
export type DividendSource = "exDividend" | "announced" | "estimated";

export interface MonthlyDividendItem {
  symbol: string;
  name: string | null;
  market: string;
  /** 除息日 YYYY-MM-DD */
  exDate: string;
  /** 發放日 YYYY-MM-DD（payDateConfirmed＝false 時為推估） */
  payDate: string;
  /** 發放日是否為來源公告的實際日期 */
  payDateConfirmed: boolean;
  /** 每股金額（原幣別、稅前） */
  perShare: number;
  /** 入帳台幣金額（美股為扣 30% 預扣稅後；台股單筆滿 2 萬扣二代健保） */
  amountTwd: number;
  source: DividendSource;
  /** 每股金額是否為推估（推估的配息，或已公告除息日但金額待公告） */
  amountEstimated: boolean;
}

export interface MonthlyDividend {
  /** YYYY-MM */
  month: string;
  totalTwd: number;
  items: MonthlyDividendItem[];
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addYear(date: string): string {
  // 2/29 遇平年由 Date 自動進位到 3/1，推估用途可接受
  return addYears(date, 1);
}

function addYears(date: string, years: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const d = new Date(Date.UTC(year + years, month - 1, day));
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.abs(
    (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000,
  );
}

/** 依市場與是否為 ETF 推估發放日 */
export function estimatePayDate(
  exDate: string,
  market: string,
  isEtf: boolean,
): string {
  const lag =
    market === "TW"
      ? PAY_LAG_DAYS.TW
      : isEtf
        ? PAY_LAG_DAYS.US_ETF
        : PAY_LAG_DAYS.US_STOCK;
  return addDays(exDate, lag);
}

/**
 * 把已公告配息分成兩類：
 * - 對應到近 12 個月某筆實際紀錄（同一筆配息）：只用來補實際發放日
 * - 新的配息（紀錄裡還沒有）：除息日在 ANNOUNCED_LOOKBACK_DAYS 天內或之後才採用
 */
export function splitAnnouncements(
  events: readonly DividendEvent[],
  announced: readonly AnnouncedDividend[],
  today: string,
): {
  /** 實際紀錄除息日 → 公告的發放日 */
  payDates: Map<string, string>;
  /** 尚未出現在實際紀錄的已公告配息，由舊到新 */
  fresh: AnnouncedDividend[];
} {
  const payDates = new Map<string, string>();
  const fresh: AnnouncedDividend[] = [];
  const earliest = addDays(today, -ANNOUNCED_LOOKBACK_DAYS);
  for (const item of announced) {
    const match = events.find(
      (event) => daysBetween(event.exDate, item.exDate) <= SAME_EVENT_DAYS,
    );
    if (match) {
      if (item.payDate && !payDates.has(match.exDate)) {
        payDates.set(match.exDate, item.payDate);
      }
      continue;
    }
    if (item.exDate < earliest) {
      continue;
    }
    // 不同來源公告同一筆（如證交所預告表＋ETF 收益分配表）：合併，補上缺的金額與發放日
    const index = fresh.findIndex(
      (other) => daysBetween(other.exDate, item.exDate) <= SAME_EVENT_DAYS,
    );
    if (index < 0) {
      fresh.push({ ...item });
    } else {
      fresh[index] = {
        ...fresh[index],
        amount: fresh[index].amount ?? item.amount,
        payDate: fresh[index].payDate ?? item.payDate,
      };
    }
  }
  fresh.sort((a, b) => a.exDate.localeCompare(b.exDate));
  return { payDates, fresh };
}

export interface AnnualDividendEstimate {
  /** 估算採用的各期配息（每股、原幣別），由舊到新 */
  events: DividendEvent[];
  /** 每股年配息合計 */
  perShare: number;
  /** 是否有已公告的新一期配息取代去年同期 */
  includesAnnounced: boolean;
}

/**
 * 估算一年份的配息：以近 12 個月實際紀錄為底，
 * 已公告且金額確定的新一期配息取代去年同期那一筆（反映最新配息金額）；
 * 找不到去年同期時直接加入，並剔除距該期已滿一年的舊紀錄。
 */
export function estimateAnnualDividends(
  events: readonly DividendEvent[],
  announced: readonly AnnouncedDividend[],
  today: string,
): AnnualDividendEstimate {
  const { fresh } = splitAnnouncements(events, announced, today);
  let result: DividendEvent[] = [...events];
  let includesAnnounced = false;

  for (const item of fresh) {
    if (item.amount === null) {
      continue;
    }
    const lastYear = addYears(item.exDate, -1);
    let bestIndex = -1;
    let bestGap = Infinity;
    result.forEach((event, index) => {
      const gap = daysBetween(event.exDate, lastYear);
      if (gap <= SAME_PAYOUT_DAYS && gap < bestGap) {
        bestIndex = index;
        bestGap = gap;
      }
    });
    const replacement = { exDate: item.exDate, amount: item.amount };
    if (bestIndex >= 0) {
      result[bestIndex] = replacement;
    } else {
      result = result.filter((event) => event.exDate > lastYear);
      result.push(replacement);
    }
    includesAnnounced = true;
  }

  result.sort((a, b) => a.exDate.localeCompare(b.exDate));
  return {
    events: result,
    perShare: result.reduce((sum, event) => sum + event.amount, 0),
    includesAnnounced,
  };
}

/**
 * 推估未來 months 個月（含 today 當月）每月的股利入帳（以台幣計，美股為扣 30% 預扣稅後）。
 * 優先順序：已除息實際紀錄 → 已公告配息 → 依去年同期推估。
 * - 已除息、發放日落在當月或之後的配息：照實際金額列入；發放日有公告用公告日
 * - 已公告的新配息：照公告除息日、金額、發放日列入；金額待公告時沿用推估金額
 * - 近 12 個月每一期配息往後推一年，作為下一次同期配息（該期已公告則不再推估）；
 *   金額季配以上用最近一期（含已公告，反映調升），半年／年配用去年同期（上下半年金額常不同）
 * 每月內依發放日排序；沒有入帳的月份也會列出（totalTwd = 0）。
 */
export function projectMonthlyDividends(
  holdings: readonly DividendHolding[],
  today: string,
  usdTwd: number,
  months = 12,
): MonthlyDividend[] {
  const firstMonth = today.slice(0, 7);
  const monthList = Array.from({ length: months }, (_, i) =>
    shiftMonth(firstMonth, i),
  );
  const lastMonth = monthList[monthList.length - 1];
  const byMonth = new Map<string, MonthlyDividendItem[]>(
    monthList.map((month) => [month, []]),
  );

  for (const holding of holdings) {
    if (holding.shares <= 0) {
      continue;
    }
    const { payDates, fresh } = splitAnnouncements(
      holding.events,
      holding.announced ?? [],
      today,
    );
    if (holding.events.length === 0 && fresh.length === 0) {
      continue;
    }

    // 最近一期已知金額（實際紀錄或已公告），季配以上的推估用它
    const known = [
      ...holding.events,
      ...fresh.flatMap((item) =>
        item.amount === null ? [] : [{ exDate: item.exDate, amount: item.amount }],
      ),
    ].sort((a, b) => a.exDate.localeCompare(b.exDate));
    const latestAmount = known.length > 0 ? known[known.length - 1].amount : null;
    const frequent = holding.events.length >= FREQUENT_PAYOUTS;

    const push = (
      exDate: string,
      perShare: number,
      source: DividendSource,
      amountEstimated: boolean,
      confirmedPayDate: string | null,
    ) => {
      const payDate =
        confirmedPayDate ??
        estimatePayDate(exDate, holding.market, holding.isEtf);
      const month = payDate.slice(0, 7);
      if (month < firstMonth || month > lastMonth) {
        return;
      }
      byMonth.get(month)?.push({
        symbol: holding.symbol,
        name: holding.name,
        market: holding.market,
        exDate,
        payDate,
        payDateConfirmed: confirmedPayDate !== null,
        perShare,
        amountTwd: dividendTwd(holding.shares, perShare, holding.market, usdTwd),
        source,
        amountEstimated,
      });
    };

    /** 去年同期那一筆的金額（半年／年配推估用） */
    const lastYearAmount = (exDate: string): number | null => {
      const target = addYears(exDate, -1);
      const match = holding.events.find(
        (event) => daysBetween(event.exDate, target) <= SAME_PAYOUT_DAYS,
      );
      return match ? match.amount : null;
    };

    for (const item of fresh) {
      const amount =
        item.amount ??
        (frequent ? latestAmount : (lastYearAmount(item.exDate) ?? latestAmount));
      if (amount === null) {
        continue;
      }
      push(
        item.exDate,
        amount,
        item.exDate <= today ? "exDividend" : "announced",
        item.amount === null,
        item.payDate,
      );
    }

    for (const event of holding.events) {
      push(
        event.exDate,
        event.amount,
        "exDividend",
        false,
        payDates.get(event.exDate) ?? null,
      );

      const nextExDate = addYear(event.exDate);
      const alreadyRecorded =
        holding.events.some(
          (other) => daysBetween(other.exDate, nextExDate) <= SAME_PAYOUT_DAYS,
        ) ||
        fresh.some(
          (item) => daysBetween(item.exDate, nextExDate) <= SAME_PAYOUT_DAYS,
        );
      if (!alreadyRecorded) {
        push(
          nextExDate,
          frequent && latestAmount !== null ? latestAmount : event.amount,
          "estimated",
          true,
          null,
        );
      }
    }
  }

  return monthList.map((month) => {
    const items = (byMonth.get(month) ?? []).sort(
      (a, b) =>
        a.payDate.localeCompare(b.payDate) || b.amountTwd - a.amountTwd,
    );
    return {
      month,
      totalTwd: items.reduce((sum, item) => sum + item.amountTwd, 0),
      items,
    };
  });
}
