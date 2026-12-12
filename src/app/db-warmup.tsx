"use client";

import { useEffect } from "react";

/** Neon 預設閒置 5 分鐘休眠；離開超過 4 分鐘再回來就先叫醒 */
const IDLE_MS = 4 * 60 * 1000;

/**
 * 畫面切回前景時（手機從背景打開 App、切回分頁）先打一個輕量請求喚醒資料庫，
 * 讓接下來點的頁面不用再等資料庫開機。不顯示任何東西。
 */
export function DbWarmup() {
  useEffect(() => {
    // 剛載入的頁面已經查過資料庫，從現在起算閒置
    let lastActive = Date.now();
    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        lastActive = Date.now();
        return;
      }
      if (Date.now() - lastActive < IDLE_MS) return;
      lastActive = Date.now();
      fetch("/api/warm", { cache: "no-store" }).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  return null;
}
