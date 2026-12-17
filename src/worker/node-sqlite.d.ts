// Minimal typings for Node's built-in SQLite module, used only by the Node-based API tests.
declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): {
      get(...args: unknown[]): Record<string, unknown> | undefined;
      all(...args: unknown[]): Record<string, unknown>[];
      run(...args: unknown[]): { changes: number; lastInsertRowid: number };
    };
  }
}
