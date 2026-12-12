import { SkeletonBlock, SkeletonTitle } from "@/app/route-skeleton";

/** 切到資產時先出的畫面：標題＋總覽、走勢、配置、持股、配息、貸款骨架 */
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <SkeletonTitle>資產負債表</SkeletonTitle>
      <SkeletonBlock className="mt-3 h-36" />
      <SkeletonBlock className="mt-3 h-72" />
      <SkeletonBlock className="mt-3 h-40" />
      <SkeletonBlock className="mt-3 h-64" />
      <SkeletonBlock className="mt-3 h-72" />
      <SkeletonBlock className="mt-3 h-24" />
    </main>
  );
}
