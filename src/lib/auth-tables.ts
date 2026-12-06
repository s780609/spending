/**
 * 登入用資料表（auth_sessions、login_attempts）的自動建立。
 *
 * 登入本身就要讀寫這兩張表，若部署前忘了跑 `npm run db:push`，會變成誰都登不進去。
 * 因此查詢遇到「資料表不存在」時自動建表再重試一次；平常不多打任何查詢。
 *
 * DDL 必須與 src/db/schema.ts 的定義（drizzle-kit 產生的 SQL）完全一致，
 * 之後再跑 db:push 才不會被當成 schema 差異；auth-tables.test.ts 會比對。
 */
export const AUTH_TABLES_DDL = [
  `CREATE TABLE IF NOT EXISTS "auth_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "login_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS "login_attempts_created_at_idx" ON "login_attempts" USING btree ("created_at")`,
];

/** PostgreSQL undefined_table；drizzle 會把驅動的錯誤包在 cause 裡，往下找 */
export function isUndefinedTableError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    if ((current as { code?: unknown }).code === "42P01") {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * 執行 fn；若因資料表不存在而失敗，呼叫 createTables 後重試一次。
 * 同一個執行個體內併發的請求共用同一次建表。
 */
export function createAuthTableGuard(createTables: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  return async function withAuthTables<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (!isUndefinedTableError(error)) {
        throw error;
      }
      pending ??= createTables().catch((createError: unknown) => {
        pending = undefined;
        throw createError;
      });
      await pending;
      return fn();
    }
  };
}
