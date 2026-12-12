import { describe, expect, it } from "vitest";
import {
  parseNasdaqDividends,
  parseRocDate,
  parseTwseExDividendTable,
  parseUsDate,
} from "./dividend-announcements";

describe("parseRocDate", () => {
  it("民國年月日轉西元", () => {
    expect(parseRocDate("115年12月14日")).toBe("2026-12-14");
    expect(parseRocDate("115/01/05")).toBe("2026-01-05");
  });

  it("無法辨識回 null", () => {
    expect(parseRocDate("待公告")).toBeNull();
    expect(parseRocDate("")).toBeNull();
  });
});

describe("parseUsDate", () => {
  it("MM/DD/YYYY 轉 ISO，N/A 回 null", () => {
    expect(parseUsDate("12/22/2026")).toBe("2026-12-22");
    expect(parseUsDate("3/5/2027")).toBe("2027-03-05");
    expect(parseUsDate("N/A")).toBeNull();
  });
});

describe("parseTwseExDividendTable", () => {
  const fields = [
    "除權除息日期",
    "股票代號",
    "名稱",
    "除權息",
    "無償配股率",
    "現金增資配股率",
    "現金增資認購價",
    "現金股利",
    "詳細資料",
    "參考價<br>試算",
    "最近一次申報資料 季別/日期",
    "最近一次申報每股 (單位)淨值",
    "最近一次申報每股 (單位)盈餘",
  ];
  const row = (date: string, code: string, type: string, cash: string) => [
    date,
    code,
    "名稱",
    type,
    "0.00000000",
    "0.00000000",
    "0.00000000",
    cash,
    "除權息資料",
    "試算",
    "",
    "0.00",
    "",
  ];

  it("依代號分組、解析現金股利；待公告金額為 null；只除權略過", () => {
    const table = parseTwseExDividendTable({
      stat: "OK",
      fields,
      data: [
        row("115年12月10日", "2330", "息", "7.00000000"),
        row("115年12月16日", "00404A", "息", "待公告實際收益分配金額"),
        row("115年12月20日", "9999", "權", "0.00000000"),
        row("116年03月17日", "2330", "息", "8.00000000"),
      ],
    });
    expect(table?.get("2330")).toEqual([
      { exDate: "2026-12-10", amount: 7, payDate: null },
      { exDate: "2027-03-17", amount: 8, payDate: null },
    ]);
    expect(table?.get("00404A")).toEqual([
      { exDate: "2026-12-16", amount: null, payDate: null },
    ]);
    expect(table?.has("9999")).toBe(false);
  });

  it("格式不符回 null（呼叫端退回推估）", () => {
    expect(parseTwseExDividendTable({ stat: "很抱歉，沒有符合條件的資料!" })).toBeNull();
    expect(parseTwseExDividendTable(null)).toBeNull();
  });
});

describe("parseNasdaqDividends", () => {
  it("解析配息列（含已宣告未發放），依除息日排序", () => {
    const result = parseNasdaqDividends({
      data: {
        dividends: {
          rows: [
            {
              exOrEffDate: "12/22/2026",
              type: "Cash",
              amount: "$1.85",
              declarationDate: "12/18/2026",
              recordDate: "12/22/2026",
              paymentDate: "12/24/2026",
            },
            {
              exOrEffDate: "09/28/2026",
              type: "Cash",
              amount: "$1.90",
              declarationDate: "09/25/2026",
              recordDate: "09/28/2026",
              paymentDate: "N/A",
            },
            { exOrEffDate: "N/A", amount: "N/A", paymentDate: "N/A" },
          ],
        },
      },
    });
    expect(result).toEqual([
      { exDate: "2026-09-28", amount: 1.9, payDate: null },
      { exDate: "2026-12-22", amount: 1.85, payDate: "2026-12-24" },
    ]);
  });

  it("查無資料回空陣列；回應格式不對回 null", () => {
    expect(parseNasdaqDividends({ data: null, status: { rCode: 400 } })).toEqual([]);
    expect(parseNasdaqDividends({ data: { dividends: null } })).toEqual([]);
    expect(parseNasdaqDividends("oops")).toBeNull();
  });
});
