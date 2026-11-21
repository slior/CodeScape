import type { Query } from "./query.js";

export interface Violation {
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
}

export type Check = (query: Query) => readonly Violation[];
