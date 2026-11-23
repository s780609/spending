import type { ReactNode } from "react";

/** 家庭區段外框（匯入帳單已併入明細頁，不再有子頁籤） */
export default function FamilyLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      {children}
    </main>
  );
}
