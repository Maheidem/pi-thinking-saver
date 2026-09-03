import type { ArchiveRecord } from "../archive/store.ts";

export interface ImmediateConfig { enabled: boolean; generalThresholdBytes: number; readThresholdBytes: number; headLines: number; tailLines: number; preserveErrors: boolean }
export interface ImmediateInput { toolName: string; text: string; isError: boolean; details?: unknown }

export function immediateThreshold(config: ImmediateConfig, toolName: string): number {
  return toolName.toLowerCase() === "read" ? config.readThresholdBytes : config.generalThresholdBytes;
}

export function shouldSandboxImmediate(config: ImmediateConfig, input: ImmediateInput): boolean {
  return config.enabled && !(config.preserveErrors && input.isError) && Buffer.byteLength(input.text, "utf8") > immediateThreshold(config, input.toolName);
}

export function immediatePointer(record: ArchiveRecord, input: ImmediateInput, config: ImmediateConfig): string {
  const lines = input.text.split("\n");
  const headCount = Math.min(config.headLines, lines.length);
  const tailStart = Math.max(headCount, lines.length - config.tailLines);
  const head = lines.slice(0, headCount);
  const tail = lines.slice(tailStart);
  const visible = [...head, ...tail];
  const visibleBytes = Buffer.byteLength(visible.join("\n"), "utf8");
  const omittedLines = Math.max(0, lines.length - visible.length);
  const omittedBytes = Math.max(0, record.byteLength - visibleBytes);
  const metadata = input.details === undefined ? "unavailable" : JSON.stringify(input.details);
  return [
    "[archived immediate_tool_result — before first model inspection]",
    `Archive-ID: ${record.archiveId}`,
    `SHA256: ${record.sourceContentSha256}`,
    `Tool/Source: ${input.toolName}`,
    `Error: ${input.isError}; Details: ${metadata}`,
    `Lines: ${record.lineCount}; Omitted: ${omittedLines} lines / ${omittedBytes} bytes`,
    "Preview-Head:", ...head,
    "Preview-Tail:", ...tail,
    `Recall: use ctx_read_sandbox with archive_id=${record.archiveId}`,
  ].join("\n");
}
