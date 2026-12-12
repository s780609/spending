/**
 * 已公告（尚未除息或剛除息）的配息資料：
 * - 台股：證交所「除權除息預告表」（TWT48U），一次抓全市場，含除息日與每股現金股利
 *   （ETF 常先公告除息日、金額「待公告」，此時金額為 null）
 * - 台股 ETF：證交所 ETF 收益分配表，含除息交易日、收益分配發放日與金額
 * - 美股：Nasdaq 配息紀錄，含已宣告的下一期與各期實際發放日
 * 台股個股的發放日只在公開資訊觀測站公告，沒有穩定的公開介面，仍以推估表示。
 * 兩者都不需 API key；抓不到回 null，由呼叫端退回 Yahoo 紀錄推估。
 */

/** 單筆已公告配息 */
export interface AnnouncedDividend {
  /** 除息日 YYYY-MM-DD */
  exDate: string;
  /** 每股現金股利（原幣別、稅前）；null＝已公告除息日但金額待公告 */
  amount: number | null;
  /** 實際發放日 YYYY-MM-DD；null＝來源未提供 */
  payDate: string | null;
}

const TWSE_EX_DIVIDEND_URL =
  "https://www.twse.com.tw/exchangeReport/TWT48U?response=json";
const TWSE_ETF_DIVIDEND_URL =
  "https://www.twse.com.tw/zh/ETFortune/dividendList?stkNo=";
const NASDAQ_DIVIDENDS_URL = "https://api.nasdaq.com/api/quote/";

/** 成功結果快取 30 分鐘；失敗只記 5 分鐘，避免來源掛掉時每次開頁都卡在逾時 */
const CACHE_TTL_MS = 30 * 60 * 1000;
const FAILURE_TTL_MS = 5 * 60 * 1000;
/** 外部來源逾時，避免拖慢資產頁 */
const FETCH_TIMEOUT_MS = 5000;

function stripTags(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()
    : "";
}

/** 民國日期「115年12月14日」或「115/12/14」→ 2026-12-14 */
export function parseRocDate(text: string): string | null {
  const match = text.match(/(\d{2,3})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]) + 1911;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 美式日期「12/22/2026」→ 2026-12-22；「N/A」等回 null */
export function parseUsDate(text: unknown): string | null {
  const match = stripTags(text).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) {
    return null;
  }
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

function parseAmount(text: unknown): number | null {
  const cleaned = stripTags(text).replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * 解析證交所除權除息預告表，依股票代號分組（同代號依除息日排序）。
 * 只除權（無現金股利）的列略過；「待公告實際收益分配金額」視為金額未定。
 */
export function parseTwseExDividendTable(
  json: unknown,
): Map<string, AnnouncedDividend[]> | null {
  const { fields, data } = (json ?? {}) as {
    fields?: unknown;
    data?: unknown;
  };
  if (!Array.isArray(fields) || !Array.isArray(data)) {
    return null;
  }
  const names = fields.map(stripTags);
  const idxDate = names.findIndex((n) => n.includes("除權除息日期"));
  const idxCode = names.findIndex((n) => n.includes("股票代號"));
  const idxType = names.findIndex((n) => n === "除權息");
  const idxCash = names.findIndex((n) => n.includes("現金股利"));
  if (idxDate < 0 || idxCode < 0 || idxCash < 0) {
    return null;
  }

  const result = new Map<string, AnnouncedDividend[]>();
  for (const row of data) {
    if (!Array.isArray(row)) {
      continue;
    }
    const code = stripTags(row[idxCode]);
    const exDate = parseRocDate(stripTags(row[idxDate]));
    if (!code || !exDate) {
      continue;
    }
    const amount = parseAmount(row[idxCash]);
    const type = idxType >= 0 ? stripTags(row[idxType]) : "息";
    if (amount === null && !type.includes("息")) {
      continue;
    }
    const list = result.get(code) ?? [];
    list.push({ exDate, amount, payDate: null });
    result.set(code, list);
  }
  for (const list of result.values()) {
    list.sort((a, b) => a.exDate.localeCompare(b.exDate));
  }
  return result;
}

/**
 * 解析證交所 ETF 收益分配表（HTML 表格）：
 * 欄位含「除息交易日」「收益分配發放日」「收益分配金額」，日期為民國年。
 * 找不到表頭回 null；表頭在但沒有資料列回空陣列。
 */
export function parseTwseEtfDividendList(
  html: string,
  code: string,
): AnnouncedDividend[] | null {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) =>
      stripTags(cell[1]).replace(/\s+/g, ""),
    ),
  );
  const headerIndex = rows.findIndex((cells) =>
    cells.some((cell) => cell.includes("收益分配發放日")),
  );
  if (headerIndex < 0) {
    return null;
  }
  const header = rows[headerIndex];
  const idxCode = header.findIndex((cell) => cell.includes("證券代號"));
  const idxExDate = header.findIndex((cell) => cell.includes("除息交易日"));
  const idxPayDate = header.findIndex((cell) => cell.includes("收益分配發放日"));
  const idxAmount = header.findIndex((cell) => cell.includes("收益分配金額"));
  if (idxExDate < 0 || idxPayDate < 0) {
    return null;
  }

  const result: AnnouncedDividend[] = [];
  for (const cells of rows.slice(headerIndex + 1)) {
    if (cells.length <= Math.max(idxExDate, idxPayDate)) {
      continue;
    }
    if (idxCode >= 0 && cells[idxCode].toUpperCase() !== code.toUpperCase()) {
      continue;
    }
    const exDate = parseRocDate(cells[idxExDate]);
    if (!exDate) {
      continue;
    }
    result.push({
      exDate,
      amount: idxAmount >= 0 ? parseAmount(cells[idxAmount]) : null,
      payDate: parseRocDate(cells[idxPayDate]),
    });
  }
  return result.sort((a, b) => a.exDate.localeCompare(b.exDate));
}

/** 解析 Nasdaq 配息紀錄（含已宣告未除息的下一期），依除息日排序 */
export function parseNasdaqDividends(json: unknown): AnnouncedDividend[] | null {
  const rows = (json as { data?: { dividends?: { rows?: unknown } } } | null)
    ?.data?.dividends?.rows;
  if (rows === null || rows === undefined) {
    // 查無資料（代號錯或沒配過息）：與抓失敗區分，回空陣列
    return (json as { data?: unknown } | null)?.data === undefined ? null : [];
  }
  if (!Array.isArray(rows)) {
    return null;
  }
  const result: AnnouncedDividend[] = [];
  for (const row of rows) {
    const { exOrEffDate, amount, paymentDate } = (row ?? {}) as Record<
      string,
      unknown
    >;
    const exDate = parseUsDate(exOrEffDate);
    const value = parseAmount(amount);
    if (!exDate || value === null) {
      continue;
    }
    result.push({ exDate, amount: value, payDate: parseUsDate(paymentDate) });
  }
  return result.sort((a, b) => a.exDate.localeCompare(b.exDate));
}

const cache = new Map<string, { expires: number; value: Promise<unknown> }>();

/** 以 key 快取非同步結果（同時多個請求共用同一個 Promise）；null 視為失敗、短暫快取 */
function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) {
    return hit.value as Promise<T | null>;
  }
  const value = load().catch(() => null);
  cache.set(key, { expires: now + CACHE_TTL_MS, value });
  void value.then((result) => {
    if (result === null) {
      cache.set(key, { expires: Date.now() + FAILURE_TTL_MS, value });
    }
  });
  return value;
}

async function fetchJson(
  url: string,
  headers: Record<string, string>,
): Promise<unknown> {
  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

/** 台股 ETF 收益分配表（含發放日）；代號 00 開頭才查 */
export function fetchTwseEtfDividends(
  code: string,
): Promise<AnnouncedDividend[] | null> {
  return cached(`twse-etf-${code}`, async () => {
    try {
      const res = await fetch(
        `${TWSE_ETF_DIVIDEND_URL}${encodeURIComponent(code)}`,
        {
          headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" },
          cache: "no-store",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        },
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const list = parseTwseEtfDividendList(await res.text(), code);
      if (!list) {
        console.warn(`[dividends] 證交所 ETF 收益分配表 ${code} 格式無法解析`);
      }
      return list;
    } catch (error) {
      console.warn(`[dividends] 證交所 ETF 收益分配表 ${code} 抓取失敗`, String(error));
      return null;
    }
  });
}

/** 證交所除權除息預告表（全市場），依代號分組 */
export function fetchTwseExDividendSchedule(): Promise<Map<
  string,
  AnnouncedDividend[]
> | null> {
  return cached("twse-twt48u", async () => {
    try {
      const json = await fetchJson(TWSE_EX_DIVIDEND_URL, {
        "User-Agent": "Mozilla/5.0",
        Accept: "application/json",
      });
      const table = parseTwseExDividendTable(json);
      if (!table) {
        console.warn("[dividends] 證交所除權除息預告表格式無法解析");
      }
      return table;
    } catch (error) {
      console.warn("[dividends] 證交所除權除息預告表抓取失敗", String(error));
      return null;
    }
  });
}

async function fetchNasdaq(
  symbol: string,
  assetClass: "stocks" | "etf",
): Promise<AnnouncedDividend[] | null> {
  try {
    const json = await fetchJson(
      `${NASDAQ_DIVIDENDS_URL}${encodeURIComponent(symbol)}/dividends?assetclass=${assetClass}`,
      {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
      },
    );
    return parseNasdaqDividends(json);
  } catch (error) {
    console.warn(`[dividends] Nasdaq ${symbol} 抓取失敗`, String(error));
    return null;
  }
}

/** 美股配息紀錄（Nasdaq）：先當個股查，查無資料再當 ETF 查 */
export function fetchUsAnnouncedDividends(
  symbol: string,
): Promise<AnnouncedDividend[] | null> {
  const upper = symbol.toUpperCase();
  return cached(`nasdaq-${upper}`, async () => {
    const asStock = await fetchNasdaq(upper, "stocks");
    if (asStock && asStock.length > 0) {
      return asStock;
    }
    const asEtf = await fetchNasdaq(upper, "etf");
    return asEtf ?? asStock;
  });
}

/**
 * 單檔已公告配息。台股從預告表（呼叫端先抓一次、傳入 Promise 共用）取對應代號，
 * ETF（00 開頭）再加上收益分配表的發放日；代號去掉 .TW／.TWO 後綴比對；
 * 上櫃股票不在證交所預告表，會是空陣列。
 * 抓不到回 null。
 */
export async function fetchAnnouncedDividends(
  market: string,
  symbol: string,
  twseSchedule: Promise<Map<string, AnnouncedDividend[]> | null>,
): Promise<AnnouncedDividend[] | null> {
  if (market === "TW") {
    const code = symbol.replace(/\.TWO?$/i, "").toUpperCase();
    // ETF 另查收益分配表取得實際發放日；個股沒有公開的發放日資料
    const [table, etf] = await Promise.all([
      twseSchedule,
      code.startsWith("00") ? fetchTwseEtfDividends(code) : Promise.resolve(null),
    ]);
    if (!table && !etf) {
      return null;
    }
    // 收益分配表放前面：同一筆配息合併時優先採用它的發放日與金額
    return [...(etf ?? []), ...(table?.get(code) ?? [])];
  }
  return fetchUsAnnouncedDividends(symbol);
}
