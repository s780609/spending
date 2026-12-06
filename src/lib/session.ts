import { and, eq, gt, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { authSessions, loginAttempts } from "@/db/schema";
import { AUTH_TABLES_DDL, createAuthTableGuard } from "@/lib/auth-tables";
import {
  generateSessionToken,
  getAuthConfig,
  hashSessionToken,
  isWellFormedToken,
  LOGIN_WINDOW_MINUTES,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth";

/** 登入相關查詢都包在這裡：資料表不存在時自動建立後重試（免手動 db:push） */
const withAuthTables = createAuthTableGuard(async () => {
  console.warn("[auth] 找不到登入資料表，自動建立 auth_sessions / login_attempts");
  const db = getDb();
  for (const statement of AUTH_TABLES_DDL) {
    await db.execute(sql.raw(statement));
  }
});

/** 驗證 cookie 裡的 session token：格式正確、DB 有對應列且未過期 */
export async function verifySessionToken(
  token: string | undefined,
): Promise<boolean> {
  const config = getAuthConfig();
  if (!config || !isWellFormedToken(token)) {
    return false;
  }
  const [row] = await withAuthTables(() =>
    getDb()
      .select({ tokenHash: authSessions.tokenHash })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.tokenHash, hashSessionToken(token, config)),
          gt(authSessions.expiresAt, sql`now()`),
        ),
      )
      .limit(1),
  );
  return row !== undefined;
}

/**
 * Server Action 開頭呼叫：未登入一律導回登入頁。
 * Server Action 是可被直接 POST 的公開端點，不能只靠 proxy 擋。
 */
export async function requireAuth(): Promise<void> {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value))) {
    redirect("/login");
  }
}

/** 建立新 session 並寫入 cookie；順便清掉過期的 session */
export async function createSession(): Promise<void> {
  const config = getAuthConfig();
  if (!config) {
    throw new Error("登入設定不完整");
  }
  const token = generateSessionToken();
  await withAuthTables(async () => {
    const db = getDb();
    await db
      .delete(authSessions)
      .where(lt(authSessions.expiresAt, sql`now()`));
    await db.insert(authSessions).values({
      tokenHash: hashSessionToken(token, config),
      expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
    });
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  });
}

/** 登出：刪掉 DB 裡的 session（被偷走的 cookie 也立即失效）並清 cookie */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const config = getAuthConfig();
  if (config && isWellFormedToken(token)) {
    await withAuthTables(() =>
      getDb()
        .delete(authSessions)
        .where(eq(authSessions.tokenHash, hashSessionToken(token, config))),
    );
  }
  cookieStore.delete(SESSION_COOKIE);
}

const windowStart = sql`now() - make_interval(mins => ${LOGIN_WINDOW_MINUTES})`;

/** 時間窗內的登入失敗次數（此 IP / 全站） */
export async function countRecentLoginFailures(
  ip: string,
): Promise<{ ip: number; global: number }> {
  const [row] = await withAuthTables(() =>
    getDb()
      .select({
        ip: sql<number>`count(*) filter (where ${loginAttempts.ip} = ${ip})`.mapWith(
          Number,
        ),
        global: sql<number>`count(*)`.mapWith(Number),
      })
      .from(loginAttempts)
      .where(gt(loginAttempts.createdAt, windowStart)),
  );
  return { ip: row?.ip ?? 0, global: row?.global ?? 0 };
}

/** 記錄一次登入失敗，並清掉一天前的舊紀錄 */
export async function recordLoginFailure(ip: string): Promise<void> {
  await withAuthTables(async () => {
    const db = getDb();
    await db.insert(loginAttempts).values({ ip });
    await db
      .delete(loginAttempts)
      .where(lt(loginAttempts.createdAt, sql`now() - interval '1 day'`));
  });
}

/** 登入成功：清掉此 IP 的失敗紀錄 */
export async function clearLoginFailures(ip: string): Promise<void> {
  await withAuthTables(() =>
    getDb().delete(loginAttempts).where(eq(loginAttempts.ip, ip)),
  );
}
