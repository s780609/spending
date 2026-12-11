import { describe, expect, it } from "vitest";
import {
  autoFamilyCategory,
  familyCardCategory,
  familyCompleteMonths,
} from "./family-category";

describe("autoFamilyCategory 家庭帳戶明細", () => {
  it("常見摘要與備註自動分類", () => {
    expect(autoFamilyCategory("媒體轉出", "台電電費05605130200")).toBe(
      "水電瓦斯",
    );
    expect(autoFamilyCategory("媒體轉帳", "台新卡費許廷煥")).toBe("卡費");
    expect(autoFamilyCategory("轉帳存入", "轉出288818****2142")).toBe(
      "內部轉帳",
    );
    expect(autoFamilyCategory("存款息", "")).toBe("利息");
    expect(autoFamilyCategory("CD轉入", "ATM 803-00008885****1 148")).toBe(
      "內部轉帳",
    );
    expect(autoFamilyCategory("CD存款", "ATM 812-00288810****6 516")).toBe(
      "內部轉帳",
    );
    expect(autoFamilyCategory("CD轉出", "**8604 廷煥昱臻房租")).toBe("房租");
    expect(autoFamilyCategory("CD轉入", "148 生活費")).toBe("生活費");
    expect(autoFamilyCategory("CD轉出", "**8722 許欣予７６５１")).toBe("教育");
    expect(autoFamilyCategory("CD轉出", "完全看不出來的備註")).toBe("未分類");
  });
});

describe("familyCardCategory 信用卡明細", () => {
  it("消費依關鍵字映射進家庭分類", () => {
    expect(familyCardCategory("連加＊連加＊統一超商TAIPEI", 25)).toBe("飲食");
    expect(familyCardCategory("ＣＯＵＰＡＮＧTAIPEI", 300)).toBe("日用");
    expect(familyCardCategory("嘟嘟房台北車站站", 60)).toBe("交通");
    expect(familyCardCategory("欣泰瓦斯費", 850)).toBe("水電瓦斯");
    expect(familyCardCategory("連加＊連加＊ＸｐａｒｋTAIPEI", 190)).toBe("娛樂");
    expect(familyCardCategory("連加＊連加＊兒童新樂園TAIPEI", 221)).toBe("娛樂");
    expect(familyCardCategory("小人國主題樂園", 1500)).toBe("娛樂");
    expect(familyCardCategory("力行國際貿易有限公司New Ta", 90)).toBe("娛樂");
    expect(familyCardCategory("HILTON OKINAWA CHATAN ROKINAW", 31203)).toBe("娛樂");
    expect(familyCardCategory("YAKINIKU RYUKYUNOUSHI TYAOKINAW", 4781)).toBe("娛樂");
    expect(familyCardCategory("盛豐行股份有限公MIAOLI", 1000)).toBe("娛樂");
    expect(familyCardCategory("明曜百貨Taipei", 1000)).toBe("日用");
    expect(familyCardCategory("連加＊化石先生Taipei", 300)).toBe("娛樂");
    expect(familyCardCategory("連加＊連加＊萊爾富TAIPEI", 59)).toBe("飲食");
    expect(familyCardCategory("連加＊８５˚Ｃ五股成泰Taipei", 120)).toBe("飲食");
    expect(familyCardCategory("連加＊連加＊八方雲集TAIPEI", 90)).toBe("飲食");
    expect(familyCardCategory("連加＊秀泰生活樹林店Taipei", 1183)).toBe("飲食");
    expect(familyCardCategory("連加＊Ｋ區東森廣場Taipei", 390)).toBe("飲食");
    expect(
      familyCardCategory("連加＊LINEPAY*WU GU QU GONGTAIPEI", 10),
    ).toBe("飲食");
    expect(
      familyCardCategory("悠遊卡自動加值－台北捷運台北捷運 /TW", 500),
    ).toBe("交通");
  });

  it("繳款歸卡費，一般退款依店家分類（負數淨掉）", () => {
    expect(
      familyCardCategory("台新銀行帳戶自動轉帳扣繳台新信用 卡款", -65785),
    ).toBe("卡費");
    expect(familyCardCategory("ＣＯＵＰＡＮＧTAIPEI", -59)).toBe("日用");
  });

  it("無法判斷時回傳未分類", () => {
    expect(familyCardCategory("連加＊連加＊聚珍臺灣TAIPEI", 301)).toBe(
      "未分類",
    );
  });

  it("LINE Pay（連加開頭）未滿 200 元且無其他規則命中時歸飲食", () => {
    expect(familyCardCategory("連加＊連加＊聚珍臺灣TAIPEI", 199)).toBe("飲食");
    expect(familyCardCategory("連加＊連加＊聚珍臺灣TAIPEI", 200)).toBe(
      "未分類",
    );
    // 其他規則優先：停車仍歸交通、兒童新樂園仍歸娛樂
    expect(familyCardCategory("連加＊嘟嘟房台北車站站", 60)).toBe("交通");
    expect(familyCardCategory("連加＊連加＊兒童新樂園TAIPEI", 45)).toBe("娛樂");
    // 非連加開頭不套用
    expect(familyCardCategory("聚珍臺灣TAIPEI", 50)).toBe("未分類");
  });
});

describe("familyCompleteMonths", () => {
  it("需有 M 月對帳單與 M+1 月卡單才算完整，結果升冪", () => {
    expect(
      familyCompleteMonths(
        ["2026-11", "2026-09", "2026-10", "2026-12"],
        ["2026-10", "2026-11", "2026-12"],
      ),
    ).toEqual(["2026-09", "2026-10", "2026-11"]);
  });
});
