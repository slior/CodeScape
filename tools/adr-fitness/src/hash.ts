import { createHash } from "node:crypto";

export function sha256Hex(text: string): string {
  return "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
}

function u64be(n: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(n), 0);
  return buf;
}

export function sha256OfRecords(
  records: readonly { readonly path: string; readonly content: Uint8Array }[],
): string {
  const hash = createHash("sha256");
  for (const rec of records) {
    const pathBytes = Buffer.from(rec.path, "utf8");
    hash.update(u64be(pathBytes.byteLength));
    hash.update(pathBytes);
    hash.update(u64be(rec.content.byteLength));
    hash.update(rec.content);
  }
  return "sha256:" + hash.digest("hex");
}
