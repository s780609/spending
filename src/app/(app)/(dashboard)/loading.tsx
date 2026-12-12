import { SkeletonBlock, SkeletonTitle } from "@/app/route-skeleton";

/** 切到總覽時先出的畫面：標題＋淨資產＋三張摘要卡骨架 */
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <SkeletonTitle>總覽</SkeletonTitle>
      <SkeletonBlock className="mt-4 h-36" />
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <SkeletonBlock className="h-52" />
        <SkeletonBlock className="h-52" />
        <SkeletonBlock className="h-52" />
      </div>
    </main>
  );
}
