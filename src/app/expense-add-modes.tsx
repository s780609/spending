"use client";

import { useActionState, useState, type ReactNode } from "react";
import { importCsv, type ImportState } from "@/app/actions";

const initialState: ImportState = { message: "" };

const MODES = [
  { key: "manual", label: "手動" },
  { key: "csv", label: "匯入 CSV" },
] as const;

/** 新增支出面板：切換手動輸入或匯入電子發票 CSV */
export function ExpenseAddModes({ manual }: { manual: ReactNode }) {
  const [mode, setMode] = useState<"manual" | "csv">("manual");

  return (
    <>
      <div className="mt-3 flex w-fit rounded-full bg-gray-950/[0.04] dark:bg-white/[0.04] p-1 ring-1 ring-inset ring-gray-950/5 dark:ring-white/5">
        {MODES.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setMode(item.key)}
            className={`rounded-full px-4 py-1.5 text-xs whitespace-nowrap ${
              mode === item.key
                ? "bg-white dark:bg-gray-800 font-semibold text-gray-950 dark:text-emerald-300 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10"
                : "font-medium text-gray-600 dark:text-gray-400 hover:text-gray-950 dark:hover:text-white"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {mode === "manual" ? manual : <CsvImportForm />}
    </>
  );
}

function CsvImportForm() {
  const [state, formAction, isPending] = useActionState(importCsv, initialState);

  return (
    <div className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-950/10 dark:ring-white/10">
      <p className="text-xs leading-5 text-gray-400 dark:text-gray-500 text-pretty">
        上傳財政部電子發票的消費明細 CSV，兩種格式皆可：每月寄送的彙整檔（| 分隔），或到官網下載的「雲端發票明細」檔（逗號分隔、含中文標題列），系統會自動辨識。同一張發票重複匯入會自動略過，作廢發票不會匯入。
      </p>
      <form action={formAction} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="file"
          name="file"
          accept=".csv,text/csv"
          required
          className="block w-full text-sm text-gray-600 dark:text-gray-400 file:mr-4 file:rounded-full file:border-0 file:bg-gray-950/5 dark:file:bg-white/10 file:px-4 file:py-2 file:text-sm file:font-medium file:text-gray-950 dark:file:text-gray-50 dark:text-gray-50 hover:file:bg-gray-950/10 dark:hover:file:bg-white/20 sm:flex-1"
        />
        <button
          type="submit"
          disabled={isPending}
          className="shrink-0 rounded-full bg-gray-950 dark:bg-emerald-400 px-4 py-2 text-sm font-medium text-white dark:text-gray-950 hover:bg-gray-800 dark:hover:bg-emerald-300 dark:hover:text-gray-950 disabled:opacity-50"
        >
          {isPending ? "匯入中…" : "開始匯入"}
        </button>
      </form>

      {state.message && (
        <div className="mt-3 rounded-xl bg-gray-950/[0.025] dark:bg-white/[0.025] p-3 text-sm ring-1 ring-inset ring-gray-950/5 dark:ring-white/5">
          <p className="font-medium text-gray-950 dark:text-gray-50">{state.message}</p>
          {state.imported !== undefined && (
            <ul className="mt-1 leading-6 text-gray-600 dark:text-gray-400">
              <li>新增 {state.imported} 筆</li>
              <li>略過重複 {state.skipped} 筆</li>
              <li>作廢發票 {state.voided} 張</li>
              {state.parseErrors ? <li>無法解析 {state.parseErrors} 列</li> : null}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
