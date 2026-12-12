/**
 * 切頁時的 loading 畫面零件：畫出目的頁的標題與各區骨架（版面對齊頁面本身的串流骨架），
 * 點下導覽馬上換頁，接著各區資料各自載入，不會有整片蓋板。
 */

/** 區塊骨架；className 帶高度與上方間距 */
export function SkeletonBlock({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl bg-gray-200/70 dark:bg-gray-700/70 ${className}`}
    />
  );
}

/** 頁面標題（靜態文字，跟頁面本身一樣） */
export function SkeletonTitle({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <h1
      className={`text-2xl font-bold tracking-tight text-gray-950 dark:text-gray-50 ${className}`}
    >
      {children}
    </h1>
  );
}
