import { readFileSync } from "node:fs";
import { sha256OfRecords } from "./hash.js";
import { comparePath, relativePosix } from "./paths.js";

/**
 * Digests the shipped API contract together with the files in one check closure.
 *
 * The contract is the first record and has an empty path. Each closure file follows, sorted by its path relative to `checksDir`, as that relative path and the file's raw bytes.
 *
 * @param apiContractBytes - Bytes of the shipped `api-contract.json`.
 * @param checksDir - Directory the closure paths are relative to.
 * @param closureAbsFiles - Absolute paths of the check file and the files it imports.
 * @returns A `sha256:` digest. The same files in a different order produce the same digest.
 */
export function computeChecksHash(
  apiContractBytes: Uint8Array,
  checksDir: string,
  closureAbsFiles: readonly string[],
): string {
  const sorted = [...closureAbsFiles].sort((a, b) =>
    comparePath(relativePosix(checksDir, a), relativePosix(checksDir, b)),
  );
  return sha256OfRecords([
    { path: "", content: apiContractBytes },
    ...sorted.map((abs) => ({
      path: relativePosix(checksDir, abs),
      content: new Uint8Array(readFileSync(abs)),
    })),
  ]);
}
