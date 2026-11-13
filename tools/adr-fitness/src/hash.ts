import { createHash } from "node:crypto";

export function sha256Hex(text: string): string {
  return "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
}
