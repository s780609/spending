import { describe, expect, it } from "vitest";
import { duePayablesSummary, payableStatus } from "./payables";

const TODAY = "2026-11-23";

describe("payableStatus", () => {
  it("有繳費日即為已繳，不論期限", () => {
    expect(payableStatus({ dueDate: "2025-01-01", paidOn: "2026-01-05" }, TODAY)).toBe("paid");
  });

  it("期限已過且未繳為逾期", () => {
    expect(payableStatus({ dueDate: "2026-11-22", paidOn: null }, TODAY)).toBe("overdue");
  });

  it("期限就是今天仍算今年到期（還沒逾期）", () => {
    expect(payableStatus({ dueDate: "2026-11-23", paidOn: null }, TODAY)).toBe("due");
  });

  it("期限在今年稍後為今年到期", () => {
    expect(payableStatus({ dueDate: "2026-12-31", paidOn: null }, TODAY)).toBe("due");
  });

  it("期限在明年以後為尚未到期", () => {
    expect(payableStatus({ dueDate: "2027-01-01", paidOn: null }, TODAY)).toBe("upcoming");
    expect(payableStatus({ dueDate: "2029-06-30", paidOn: null }, TODAY)).toBe("upcoming");
  });
});

describe("duePayablesSummary", () => {
  it("只計入逾期與今年到期的未繳款項", () => {
    const summary = duePayablesSummary(
      [
        { dueDate: "2026-03-01", paidOn: null, amount: "1000" },
        { dueDate: "2026-12-31", paidOn: null, amount: "2500.5" },
        { dueDate: "2026-12-31", paidOn: "2026-11-01", amount: "9999" },
        { dueDate: "2028-12-31", paidOn: null, amount: "8888" },
      ],
      TODAY,
    );
    expect(summary).toEqual({ count: 2, total: 3500.5 });
  });

  it("沒有到期款項時為 0", () => {
    expect(duePayablesSummary([], TODAY)).toEqual({ count: 0, total: 0 });
  });
});
