import { describe, expect, it } from "vitest";
import {
  dividendTwd,
  estimateAnnualDividends,
  estimatePayDate,
  projectMonthlyDividends,
  type DividendHolding,
} from "./dividend-schedule";

const TODAY = "2026-11-03";

function holding(
  overrides: Partial<DividendHolding> & Pick<DividendHolding, "symbol">,
): DividendHolding {
  return {
    name: null,
    market: "TW",
    shares: 1000,
    isEtf: false,
    events: [],
    ...overrides,
  };
}

describe("estimatePayDate", () => {
  it("台股除息後約 24 天", () => {
    expect(estimatePayDate("2026-11-17", "TW", true)).toBe("2026-12-11");
  });

  it("美股 ETF 約 4 天、個股約 3 週", () => {
    expect(estimatePayDate("2026-12-21", "US", true)).toBe("2026-12-25");
    expect(estimatePayDate("2026-11-19", "US", false)).toBe("2026-12-10");
  });
});

describe("dividendTwd", () => {
  it("台股單筆未滿 2 萬照原額", () => {
    expect(dividendTwd(5081, 3.88, "TW", 32)).toBe(19714);
  });

  it("台股單筆滿 2 萬扣 2.11% 二代健保補充保費（四捨五入至元）", () => {
    // 6300 × 7 = 44,100；保費 930.51 → 931
    expect(dividendTwd(6300, 7, "TW", 32)).toBe(44100 - 931);
  });

  it("台股單筆剛好 2 萬也要扣", () => {
    expect(dividendTwd(10000, 2, "TW", 32)).toBe(20000 - 422);
  });

  it("美股不扣二代健保", () => {
    expect(dividendTwd(1000, 1, "US", 30)).toBe(Math.round(1000 * 30 * 0.7));
  });

  it("美股換匯並扣 30% 預扣稅", () => {
    expect(dividendTwd(11, 0.98, "US", 32.66)).toBe(
      Math.round(11 * 0.98 * 32.66 * 0.7),
    );
  });
});

describe("projectMonthlyDividends", () => {
  it("列出含當月起 12 個月，沒有配息的月份為 0", () => {
    const result = projectMonthlyDividends([], TODAY, 32);
    expect(result.map((m) => m.month)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
      "2027-03",
      "2027-04",
      "2027-05",
      "2027-06",
      "2027-07",
      "2027-08",
      "2027-09",
      "2027-10",
    ]);
    expect(result.every((m) => m.totalTwd === 0)).toBe(true);
  });

  it("半年配：去年同期往後推一年，金額沿用去年同期", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "006208",
          isEtf: true,
          shares: 5081,
          events: [
            { exDate: "2025-11-18", amount: 3.448 },
            { exDate: "2026-07-16", amount: 4.75 },
          ],
        }),
      ],
      TODAY,
      32,
    );
    const dec = result.find((m) => m.month === "2026-12");
    expect(dec?.items).toHaveLength(1);
    expect(dec?.items[0]).toMatchObject({
      exDate: "2026-11-18",
      perShare: 3.448,
      amountTwd: Math.round(5081 * 3.448),
      source: "estimated",
      amountEstimated: true,
      payDateConfirmed: false,
    });
    const aug = result.find((m) => m.month === "2027-08");
    expect(aug?.items[0]).toMatchObject({
      perShare: 4.75,
      source: "estimated",
    });
  });

  it("季配：推估金額用最近一期，台積電 12 月除息落在 1 月入帳", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "2330",
          shares: 6300,
          events: [
            { exDate: "2025-12-11", amount: 5 },
            { exDate: "2026-03-17", amount: 6 },
            { exDate: "2026-06-11", amount: 6 },
            { exDate: "2026-09-16", amount: 7 },
          ],
        }),
      ],
      TODAY,
      32,
    );
    expect(result.find((m) => m.month === "2026-12")?.totalTwd).toBe(0);
    const jan = result.find((m) => m.month === "2027-01");
    expect(jan?.items[0]).toMatchObject({
      exDate: "2026-12-11",
      perShare: 7,
      // 單筆滿 2 萬扣二代健保 2.11%
      amountTwd: 44100 - 931,
    });
  });

  it("已除息但尚未發放的配息照實際金額列入當月", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "AAA",
          events: [{ exDate: "2026-10-25", amount: 2 }],
        }),
      ],
      TODAY,
      32,
    );
    const nov = result.find((m) => m.month === "2026-11");
    expect(nov?.items[0]).toMatchObject({
      exDate: "2026-10-25",
      payDate: "2026-11-18",
      amountTwd: 2000,
      source: "exDividend",
      amountEstimated: false,
      payDateConfirmed: false,
    });
  });

  it("美股換算台幣，同月多檔加總並依發放日排序", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "VOO",
          market: "US",
          isEtf: true,
          shares: 100,
          events: [
            { exDate: "2025-12-22", amount: 1.85 },
            { exDate: "2026-03-26", amount: 1.8 },
            { exDate: "2026-06-29", amount: 1.75 },
            { exDate: "2026-09-28", amount: 1.9 },
          ],
        }),
        holding({
          symbol: "MSFT",
          market: "US",
          shares: 10,
          events: [
            { exDate: "2025-11-20", amount: 0.91 },
            { exDate: "2026-02-19", amount: 0.91 },
            { exDate: "2026-05-21", amount: 0.91 },
            { exDate: "2026-08-20", amount: 0.98 },
          ],
        }),
      ],
      TODAY,
      30,
    );
    const dec = result.find((m) => m.month === "2026-12");
    expect(dec?.items.map((i) => i.symbol)).toEqual(["MSFT", "VOO"]);
    // 美股扣 30% 預扣稅
    expect(dec?.totalTwd).toBe(
      Math.round(10 * 0.98 * 30 * 0.7) + Math.round(100 * 1.9 * 30 * 0.7),
    );
  });

  it("推估日與既有紀錄相近時視為同一期，不重複計入", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "BBB",
          events: [
            { exDate: "2025-11-05", amount: 1 },
            { exDate: "2026-11-02", amount: 1 },
          ],
        }),
      ],
      TODAY,
      32,
    );
    const total = result.reduce((sum, m) => sum + m.items.length, 0);
    expect(total).toBe(1);
  });
});

describe("projectMonthlyDividends：已公告配息優先、沒公告才推估", () => {
  const tsmcEvents = [
    { exDate: "2025-12-11", amount: 5 },
    { exDate: "2026-03-17", amount: 6 },
    { exDate: "2026-06-11", amount: 6 },
    { exDate: "2026-09-16", amount: 7 },
  ];

  it("已公告的新一期取代同期推估，金額用公告值，後續季配推估也跟著用最新金額", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "2330",
          shares: 1000,
          events: tsmcEvents,
          announced: [{ exDate: "2026-12-10", amount: 8, payDate: null }],
        }),
      ],
      TODAY,
      32,
    );
    const items = result.flatMap((m) => m.items);
    // 12 月那期只列公告的一筆，不再另外推估 2026-12-11
    const decPayout = items.filter((i) => i.exDate.startsWith("2026-12"));
    expect(decPayout).toHaveLength(1);
    expect(decPayout[0]).toMatchObject({
      exDate: "2026-12-10",
      perShare: 8,
      source: "announced",
      amountEstimated: false,
      payDateConfirmed: false,
      payDate: "2027-01-03",
    });
    // 2027 年 3 月那期推估改用最新公告金額 8
    const mar = items.find((i) => i.exDate === "2027-03-17");
    expect(mar).toMatchObject({ perShare: 8, source: "estimated" });
  });

  it("公告有發放日時用公告日期，並標為確定", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "VOO",
          market: "US",
          isEtf: true,
          shares: 10,
          events: [
            { exDate: "2026-03-26", amount: 1.8 },
            { exDate: "2026-06-29", amount: 1.75 },
            { exDate: "2026-09-28", amount: 1.9 },
          ],
          announced: [
            { exDate: "2026-12-21", amount: 2.1, payDate: "2026-12-23" },
          ],
        }),
      ],
      TODAY,
      30,
    );
    const dec = result.find((m) => m.month === "2026-12");
    expect(dec?.items[0]).toMatchObject({
      exDate: "2026-12-21",
      payDate: "2026-12-23",
      payDateConfirmed: true,
      perShare: 2.1,
      source: "announced",
    });
  });

  it("已公告除息日但金額待公告：日期用公告，金額沿用推估並標記", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "006208",
          isEtf: true,
          shares: 1000,
          events: [
            { exDate: "2025-11-18", amount: 3.448 },
            { exDate: "2026-07-16", amount: 4.75 },
          ],
          announced: [{ exDate: "2026-11-20", amount: null, payDate: null }],
        }),
      ],
      TODAY,
      32,
    );
    const items = result.flatMap((m) => m.items);
    const nov = items.filter((i) => i.exDate.startsWith("2026-11"));
    expect(nov).toHaveLength(1);
    expect(nov[0]).toMatchObject({
      exDate: "2026-11-20",
      // 半年配：金額用去年同期
      perShare: 3.448,
      source: "announced",
      amountEstimated: true,
    });
  });

  it("公告對應到已除息紀錄時不重複列入，只補實際發放日", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "MSFT",
          market: "US",
          shares: 10,
          events: [{ exDate: "2026-10-21", amount: 0.91 }],
          announced: [
            { exDate: "2026-10-20", amount: 0.91, payDate: "2026-11-13" },
          ],
        }),
      ],
      TODAY,
      30,
    );
    const items = result.flatMap((m) => m.items);
    const recorded = items.filter((i) => i.exDate.startsWith("2026-10"));
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      exDate: "2026-10-21",
      payDate: "2026-11-13",
      payDateConfirmed: true,
      source: "exDividend",
    });
  });

  it("沒有公告資料（抓不到）時行為與純推估相同", () => {
    const base = holding({ symbol: "2330", shares: 1000, events: tsmcEvents });
    const without = projectMonthlyDividends([base], TODAY, 32);
    const withEmpty = projectMonthlyDividends(
      [{ ...base, announced: [] }],
      TODAY,
      32,
    );
    expect(withEmpty).toEqual(without);
    expect(
      without.flatMap((m) => m.items).every((i) => i.source !== "announced"),
    ).toBe(true);
  });

  it("不同來源公告同一筆時合併：金額取預告表、發放日取收益分配表", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "0050",
          isEtf: true,
          shares: 1000,
          events: [
            { exDate: "2026-01-22", amount: 1 },
            { exDate: "2026-07-21", amount: 0.6 },
          ],
          announced: [
            { exDate: "2027-01-21", amount: null, payDate: "2027-02-10" },
            { exDate: "2027-01-21", amount: 1.2, payDate: null },
          ],
        }),
      ],
      "2026-12-12",
      32,
    );
    const items = result
      .flatMap((m) => m.items)
      .filter((i) => i.exDate.startsWith("2027-01"));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      perShare: 1.2,
      amountEstimated: false,
      payDate: "2027-02-10",
      payDateConfirmed: true,
      source: "announced",
    });
  });

  it("太舊的公告（紀錄應已涵蓋）不採用", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "CCC",
          events: [],
          announced: [{ exDate: "2026-08-01", amount: 1, payDate: null }],
        }),
      ],
      TODAY,
      32,
    );
    expect(result.every((m) => m.items.length === 0)).toBe(true);
  });

  it("除息日已過但 Yahoo 還沒更新的公告，視為已除息", () => {
    const result = projectMonthlyDividends(
      [
        holding({
          symbol: "DDD",
          events: [],
          announced: [{ exDate: "2026-11-01", amount: 1.5, payDate: null }],
        }),
      ],
      TODAY,
      32,
    );
    expect(result.flatMap((m) => m.items)[0]).toMatchObject({
      exDate: "2026-11-01",
      source: "exDividend",
      perShare: 1.5,
    });
  });
});

describe("estimateAnnualDividends", () => {
  const events = [
    { exDate: "2025-12-11", amount: 5 },
    { exDate: "2026-03-17", amount: 6 },
    { exDate: "2026-06-11", amount: 6 },
    { exDate: "2026-09-16", amount: 7 },
  ];

  it("沒有公告時就是近 12 個月合計", () => {
    const result = estimateAnnualDividends(events, [], TODAY);
    expect(result.perShare).toBe(24);
    expect(result.includesAnnounced).toBe(false);
  });

  it("已公告新一期取代去年同期", () => {
    const result = estimateAnnualDividends(
      events,
      [{ exDate: "2026-12-10", amount: 8, payDate: null }],
      TODAY,
    );
    expect(result.perShare).toBe(6 + 6 + 7 + 8);
    expect(result.events).toHaveLength(4);
    expect(result.includesAnnounced).toBe(true);
  });

  it("金額待公告的不影響年估算", () => {
    const result = estimateAnnualDividends(
      events,
      [{ exDate: "2026-12-10", amount: null, payDate: null }],
      TODAY,
    );
    expect(result.perShare).toBe(24);
    expect(result.includesAnnounced).toBe(false);
  });

  it("已在紀錄中的配息不重複計入", () => {
    const result = estimateAnnualDividends(
      events,
      [{ exDate: "2026-09-15", amount: 7, payDate: "2026-10-09" }],
      TODAY,
    );
    expect(result.perShare).toBe(24);
    expect(result.includesAnnounced).toBe(false);
  });

  it("找不到去年同期時加入，並剔除已滿一年的舊紀錄", () => {
    const result = estimateAnnualDividends(
      [
        { exDate: "2025-11-20", amount: 1 },
        { exDate: "2026-05-20", amount: 1 },
      ],
      [{ exDate: "2026-12-20", amount: 2, payDate: null }],
      TODAY,
    );
    // 2025-11-20 在 2026-12-20 一年前之外：剔除；2026-05-20 保留
    expect(result.events.map((e) => e.exDate)).toEqual([
      "2026-05-20",
      "2026-12-20",
    ]);
    expect(result.perShare).toBe(3);
  });
});
