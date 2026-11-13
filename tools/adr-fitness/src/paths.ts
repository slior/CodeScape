import { relative } from "node:path";

export function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

export function comparePath(a: string, b: string): number {
  const ap = toPosix(a);
  const bp = toPosix(b);
  if (ap < bp) return -1;
  if (ap > bp) return 1;
  return 0;
}

export function relativePosix(root: string, absPath: string): string {
  return toPosix(relative(root, absPath));
}
