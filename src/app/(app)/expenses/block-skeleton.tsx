/**
 * 區塊載入中的骨架（高度貼近實際內容，避免載完時版面大幅跳動）。
 * 外距隨各頁區塊不同，由呼叫端連同高度一起傳入 className。
 */
export function BlockSkeleton({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl bg-gray-200/70 dark:bg-gray-700/70 ${className}`}
    />
  );
}
