import { SkeletonBlock, SkeletonTitle } from "@/app/route-skeleton";

/** 切到定期支出時先出的畫面（頁籤在 layout 常駐）：標題＋表單與清單骨架 */
export default function Loading() {
  return (
    <>
      <SkeletonTitle className="mt-5">定期支出</SkeletonTitle>
      <SkeletonBlock className="mt-4 h-28" />
      <SkeletonBlock className="mt-6 h-48" />
    </>
  );
}
