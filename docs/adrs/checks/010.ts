import type { Check } from "adr-fitness";
import { filesystemImportViolations } from "./helpers.js";

export const parserDoesNotImportFs: Check = (query) => {
  const modules = query.modules("packages/parser-typescript/**/*.ts");
  return filesystemImportViolations(query, modules);
};
