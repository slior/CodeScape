import { helper } from "./util.js";
import type { Helper } from "./util.js";
import * as ts from "typescript";
import "./missing.js";
export { helper } from "./util.js";
export type { Helper };
export const value: Helper = helper();
function local(): void {
  JSON.stringify({ helper, ts });
}
local();
void import("./util.js");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require("fs");
void fs;
if (true) {
  void 0;
}
