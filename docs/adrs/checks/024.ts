import type { Check, Violation } from "adr-fitness";

const BIN = "packages/analyze/src/bin.ts";
const EXIT = "process.exit";

export const onlyBinExits: Check = (query) => {
  const violations: Violation[] = [];
  const bin = query.modules(BIN);
  for (const callee of ["main", EXIT]) {
    if (query.callsIn(bin, callee).length > 0) continue;
    violations.push({ message: `${BIN} does not call ${callee}`, file: BIN });
  }
  const others = query.modules("packages/analyze/src/**").filter((module) => module.path !== BIN);
  for (const call of query.callsIn(others, EXIT)) {
    violations.push({ message: `${call.module} calls ${EXIT}`, file: call.at.file, line: call.at.line });
  }
  return violations;
};
