import { SkeletonBlock, SkeletonTitle } from "@/app/route-skeleton";

/** 切到機車時先出的畫面：標題＋里程卡、記一筆保養、保養項目骨架 */
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 pb-24 sm:pb-8">
      <SkeletonTitle className="mt-1">機車保養</SkeletonTitle>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        YAMAHA SMAX 155 原廠保養表，里程或時間先到為準。
      </p>
      <SkeletonBlock className="mt-4 h-48" />
      <SkeletonBlock className="mt-3 h-96" />
      <SkeletonBlock className="mt-8 h-64" />
    </main>
  );
}
