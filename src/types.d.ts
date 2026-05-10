declare module "better-sqlite3-session-store" {
  import { Store } from "express-session";
  import { Database } from "better-sqlite3";

  interface Options {
    client: Database;
    expired?: { clear?: boolean; intervalMs?: number };
  }

  function factory(session: typeof import("express-session")): {
    new (options: Options): Store;
  };

  export default factory;
}

declare module "pugsql" {
  import type { Database } from "better-sqlite3";

  export class DB {
    db: Database;
    constructor(filename: string, schema?: string | null, verbose?: boolean);
    addQueries(filename: string): this;
    addFunction(name: string, fn: (...args: unknown[]) => unknown): this;
    transaction<T, A extends unknown[]>(
      fn: (...args: A) => T,
      ...args: A
    ): T;
  }
}
