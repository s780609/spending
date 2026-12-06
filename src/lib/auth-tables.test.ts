import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import { authSessions, loginAttempts } from "../db/schema";
import {
  AUTH_TABLES_DDL,
  createAuthTableGuard,
  isUndefinedTableError,
} from "./auth-tables";

const undefinedTable = () =>
  Object.assign(new Error("Failed query"), {
    cause: Object.assign(new Error('relation "auth_sessions" does not exist'), {
      code: "42P01",
    }),
  });

describe("isUndefinedTableError", () => {
  it("辨識 drizzle 包在 cause 裡的 42P01", () => {
    expect(isUndefinedTableError(undefinedTable())).toBe(true);
    expect(isUndefinedTableError({ code: "42P01" })).toBe(true);
  });

  it("其他錯誤不算", () => {
    expect(isUndefinedTableError(new Error("boom"))).toBe(false);
    expect(isUndefinedTableError({ code: "23505" })).toBe(false);
    expect(isUndefinedTableError(undefined)).toBe(false);
  });
});

describe("createAuthTableGuard", () => {
  it("資料表存在時不建表", async () => {
    const create = vi.fn(async () => {});
    const guard = createAuthTableGuard(create);
    await expect(guard(async () => "ok")).resolves.toBe("ok");
    expect(create).not.toHaveBeenCalled();
  });

  it("資料表不存在時建表後重試一次", async () => {
    const create = vi.fn(async () => {});
    const guard = createAuthTableGuard(create);
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(undefinedTable())
      .mockResolvedValueOnce("ok");
    await expect(guard(fn)).resolves.toBe("ok");
    expect(create).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("併發請求共用同一次建表", async () => {
    const create = vi.fn(async () => {});
    const guard = createAuthTableGuard(create);
    const failingOnce = () => {
      let first = true;
      return async () => {
        if (first) {
          first = false;
          throw undefinedTable();
        }
        return "ok";
      };
    };
    await Promise.all([guard(failingOnce()), guard(failingOnce())]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("其他錯誤直接拋出，不建表", async () => {
    const create = vi.fn(async () => {});
    const guard = createAuthTableGuard(create);
    await expect(
      guard(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(create).not.toHaveBeenCalled();
  });

  it("建表失敗時下次請求會再試", async () => {
    const create = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("no permission"))
      .mockResolvedValueOnce(undefined);
    const guard = createAuthTableGuard(create);
    await expect(
      guard(async () => {
        throw undefinedTable();
      }),
    ).rejects.toThrow("no permission");
    let first = true;
    await expect(
      guard(async () => {
        if (first) {
          first = false;
          throw undefinedTable();
        }
        return "ok";
      }),
    ).resolves.toBe("ok");
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe("AUTH_TABLES_DDL 與 schema.ts 一致", () => {
  const ddl = AUTH_TABLES_DDL.join("\n");

  for (const table of [authSessions, loginAttempts]) {
    const config = getTableConfig(table);
    it(`${config.name} 的每個欄位都出現在 DDL 中`, () => {
      const statement = AUTH_TABLES_DDL.find((sql) =>
        sql.startsWith(`CREATE TABLE IF NOT EXISTS "${config.name}"`),
      );
      expect(statement).toBeDefined();
      const lines = statement!.split("\n").map((line) => line.trim());
      // 欄位數一致，避免 schema 多了欄位但 DDL 沒加
      expect(lines.filter((line) => line.startsWith('"'))).toHaveLength(
        config.columns.length,
      );
      for (const column of config.columns) {
        const line = lines.find((l) => l.startsWith(`"${column.name}" `));
        expect(line, column.name).toBeDefined();
        expect(line, column.name).toContain(
          `"${column.name}" ${column.getSQLType()}`,
        );
        expect(line!.includes("PRIMARY KEY"), column.name).toBe(column.primary);
        expect(line!.includes("NOT NULL"), column.name).toBe(column.notNull);
        expect(line!.includes("DEFAULT"), column.name).toBe(
          column.hasDefault && column.columnType !== "PgSerial",
        );
      }
    });

    it(`${config.name} 的 index 都出現在 DDL 中`, () => {
      for (const index of config.indexes) {
        expect(ddl).toContain(`CREATE INDEX IF NOT EXISTS "${index.config.name}"`);
      }
    });
  }
});
