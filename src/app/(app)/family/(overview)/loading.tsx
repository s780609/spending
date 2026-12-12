import { SkeletonBlock } from "@/app/route-skeleton";

/** 切到家庭時先出的畫面（外框在 layout）：月份、摘要、走勢、分類骨架 */
export default function Loading() {
  return (
    <>
      <SkeletonBlock className="mt-5 h-8 w-56 rounded-full" />
      <SkeletonBlock className="mt-4 h-40" />
      <SkeletonBlock className="mt-3 h-72" />
      <SkeletonBlock className="mt-3 h-80" />
    </>
  );
}
