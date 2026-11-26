/**
 * Context Saver panel snapshot builder — maps the application's plain
 * panel data (reports.ts `panelSnapshot`) onto the canonical vendored
 * SettingsPanel's `PanelSnapshot` shape (pi-extension-builder v0.1.0).
 *
 * Pure data only: no host types, no rendering. The bespoke capabilities of
 * the retired per-package panel module are expressed canonically here:
 *   - usage line        → summaryLines
 *   - ledger line       → detailLines
 *   - toggle/cycle/input rows → same kinds, passed through
 *   - "(paused)" suffixes when the master switch is off → value text
 *   - excluded-tools sub-screen → info row + add input row + per-tool
 *     remove action rows inside the Soft compact section
 *   - reset/stats/doctor/paths hotkeys → shortcuts handled by the adapter's
 *     `activate` (reset keeps the old double-press confirm semantics)
 */
import type { CtxPanelSection } from "../reports.ts";
import type { PanelResult, PanelRow, PanelSnapshot, PanelSection, PanelShortcut } from "@maheidem/pi-panel-kit";

/** The application-side snapshot (reports.ts `PanelSnapshot`). */
export interface CtxSnapshotView {
  usageLine: string;
  ledgerLine: string;
  sections: CtxPanelSection[];
  excludedTools: string[];
}

/** Input row key that adds a tool to the soft-compact exclusion list. */
export const CTX_EXCLUDED_ADD_KEY = "soft.exclude.add";
/** Prefix for the per-tool remove action rows. */
export const CTX_EXCLUDED_REMOVE_PREFIX = "soft.exclude.remove:";
/** Shortcut/activate key for the destructive stats reset (double-confirm). */
export const CTX_RESET_KEY = "reset";

export const excludedRemoveKey = (tool: string): string => `${CTX_EXCLUDED_REMOVE_PREFIX}${tool}`;

/** Parse a remove-row key back into the tool name, or null. */
export function parseExcludedRemoveKey(key: string): string | null {
  return key.startsWith(CTX_EXCLUDED_REMOVE_PREFIX) ? key.slice(CTX_EXCLUDED_REMOVE_PREFIX.length) : null;
}

function convertRow(row: CtxPanelSection["rows"][number], masterPaused: boolean): PanelRow | null {
  // The old "screen" row becomes a plain info row; management moves to the
  // explicit add/remove rows appended to the section.
  if (row.kind === "screen") {
    return { ...row, kind: "info" } as PanelRow;
  }
  // Subordinate toggles read "(paused)" while the master switch is off —
  // exactly the old displayValue() behavior (only when configured "on").
  if (masterPaused && row.kind === "toggle" && row.key !== "extension.enabled" && row.rawValue === "true") {
    return { ...row, value: `${row.value} (paused)`, valueStyle: "muted" } as PanelRow;
  }
  return { ...row } as PanelRow;
}

export function buildCtxPanelSnapshot(view: CtxSnapshotView): PanelSnapshot {
  const masterRow = view.sections
    .flatMap((section) => section.rows)
    .find((row) => row.key === "extension.enabled");
  const masterPaused = masterRow?.rawValue === "false";

  const sections: PanelSection[] = view.sections.map((section) => {
    const rows: PanelRow[] = [];
    for (const row of section.rows) {
      const converted = convertRow(row, masterPaused);
      if (converted) rows.push(converted);
      if (row.kind === "screen" && row.key === "soft.excluded") {
        // Excluded-tool management replaces the old dedicated sub-screen.
        rows.push({
          key: CTX_EXCLUDED_ADD_KEY,
          label: "add excluded tool",
          value: "add…",
          kind: "input",
          rawValue: "",
          inputHint: "Tool name (case-insensitive) · Enter adds · Esc cancels",
        });
        for (const tool of view.excludedTools) {
          rows.push({
            key: excludedRemoveKey(tool),
            label: `remove ${tool}`,
            value: "remove…",
            kind: "action",
            valueStyle: "warning",
          });
        }
      }
    }
    return { title: section.title, rows };
  });

  const shortcuts: PanelShortcut[] = [
    { key: "s", label: "stats", action: "stats" },
    { key: "d", label: "doctor", action: "doctor" },
    { key: "p", label: "paths", action: "paths" },
    { key: "r", label: "reset", action: CTX_RESET_KEY },
  ];

  return {
    title: "Context Saver",
    summaryLines: [view.usageLine],
    sections,
    detailLines: [view.ledgerLine],
    idleMessage: "changes auto-save",
    shortcuts,
  };
}

export type { PanelResult };
