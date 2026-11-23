/**
 * 待繳款項狀態：
 * - paid：已繳
 * - overdue：期限已過仍未繳
 * - due：期限在今年（該年要繳）
 * - upcoming：期限在明年以後
 */
export type PayableStatus = "paid" | "overdue" | "due" | "upcoming";

/** 依繳費日與期限判斷狀態；日期皆為 YYYY-MM-DD，today 用台北時區 */
export function payableStatus(
  payable: { dueDate: string; paidOn: string | null },
  today: string,
): PayableStatus {
  if (payable.paidOn) {
    return "paid";
  }
  if (payable.dueDate < today) {
    return "overdue";
  }
  if (payable.dueDate.slice(0, 4) === today.slice(0, 4)) {
    return "due";
  }
  return "upcoming";
}

/** 逾期＋今年到期的未繳款項筆數與合計（記帳頁提醒用） */
export function duePayablesSummary(
  payables: { dueDate: string; paidOn: string | null; amount: string | number }[],
  today: string,
): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const payable of payables) {
    const status = payableStatus(payable, today);
    if (status === "overdue" || status === "due") {
      count += 1;
      total += Number(payable.amount);
    }
  }
  return { count, total };
}
