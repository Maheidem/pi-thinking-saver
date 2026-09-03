export interface RecallSlice {
  text: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  totalBytes: number;
  returnedBytes: number;
  nextOffset?: number;
  capped: boolean;
}

const DEFAULT_LINES = 2000;
const MAX_LINES = 2000;
const MAX_BYTES = 256 * 1024;

function optionalPositiveInteger(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`);
  return value;
}

/** Deterministically bounds archive recall without splitting a UTF-8 code point. */
export function boundedRecall(content: string, offset?: number, limit?: number): RecallSlice {
  const requestedOffset = optionalPositiveInteger(offset, "offset") ?? 1;
  const requestedLimit = optionalPositiveInteger(limit, "limit") ?? DEFAULT_LINES;
  const lines = content.split("\n");
  const start = Math.min(lines.length, requestedOffset - 1);
  const lineLimit = Math.min(requestedLimit, MAX_LINES);
  const selected: string[] = [];
  let bytes = 0;
  let capped = requestedLimit > MAX_LINES;

  for (let index = start; index < lines.length && selected.length < lineLimit; index++) {
    const separatorBytes = selected.length ? 1 : 0;
    const line = lines[index] ?? "";
    const lineBytes = Buffer.byteLength(line);
    if (bytes + separatorBytes + lineBytes > MAX_BYTES) {
      capped = true;
      break;
    }
    selected.push(line);
    bytes += separatorBytes + lineBytes;
  }

  const end = start + selected.length;
  if (end < lines.length) capped = true;
  const text = selected.join("\n");
  return {
    text,
    startLine: start + 1,
    endLine: end,
    totalLines: lines.length,
    totalBytes: Buffer.byteLength(content),
    returnedBytes: Buffer.byteLength(text),
    nextOffset: end < lines.length ? end + 1 : undefined,
    capped,
  };
}
