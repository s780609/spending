import { SkeletonBlock } from "@/app/route-skeleton";

/** 切到記帳明細時先出的畫面（頁籤在 layout 常駐）：月份、圖表、明細骨架 */
export default function Loading() {
  return (
    <>
      <SkeletonBlock className="mt-5 h-10 w-56 rounded-full" />
      <SkeletonBlock className="mt-4 h-32" />
      <SkeletonBlock className="mt-3 h-80" />
      <SkeletonBlock className="mt-3 h-72" />
      <SkeletonBlock className="mt-4 h-64" />
    </>
  );
}
