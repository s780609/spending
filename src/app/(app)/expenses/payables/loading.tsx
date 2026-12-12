import { SkeletonBlock, SkeletonTitle } from "@/app/route-skeleton";

/** 切到待繳款項時先出的畫面（頁籤在 layout 常駐）：標題＋表單與清單骨架 */
export default function Loading() {
  return (
    <>
      <SkeletonTitle className="mt-5">待繳款項</SkeletonTitle>
      <SkeletonBlock className="mt-4 h-28" />
      <SkeletonBlock className="mt-8 h-64" />
    </>
  );
}
