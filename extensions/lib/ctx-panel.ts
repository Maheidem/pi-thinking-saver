import type { Theme } from "@earendil-works/pi-coding-agent";
import { Input, Key, matchesKey, truncateToWidth, visibleWidth, type Component, type Focusable } from "@earendil-works/pi-tui";

export type CtxPanelRowKind = "toggle" | "input" | "cycle" | "screen";
export type CtxPanelValueStyle = "accent" | "success" | "warning" | "muted" | "text";

export interface CtxPanelRow {
  key: string;
  label: string;
  value: string;
  valueStyle?: CtxPanelValueStyle;
  kind: CtxPanelRowKind;
  /** Canonical value used for editing/toggling/cycling. */
  rawValue?: string;
  inputHint?: string;
  choices?: string[];
}

export interface CtxPanelSection {
  title: string;
  rows: CtxPanelRow[];
}

export interface CtxPanelSnapshot {
  usageLine: string;
  ledgerLine: string;
  sections: CtxPanelSection[];
  excludedTools: string[];
}

export type CtxPanelResult = { action?: "doctor" | "paths" | "stats" };

export interface CtxPanelHost {
  theme: Theme;
  initialKey?: string;
  snapshot(): CtxPanelSnapshot;
  /** Apply a canonical setting value. Return an error string or null. */
  apply(key: string, rawValue: string): string | null;
  addExcluded(tool: string): string | null;
  removeExcluded(tool: string): void;
  resetStats(): void;
  requestRender(): void;
  done(result: CtxPanelResult): void;
}

type PanelScreen = "main" | "excluded";
type FlashKind = "error" | "success" | "info";

interface Flash {
  kind: FlashKind;
  text: string;
}

const EXCLUDED_VIEW_ROWS = 10;

/**
 * Live settings panel for pi-thinking-saver.
 *
 * It intentionally computes themed output during render instead of caching it,
 * so theme changes are reflected immediately. The panel owns a single Input
 * component and propagates focus for terminal/IME cursor positioning.
 */
export class CtxPanel implements Component, Focusable {
  private readonly host: CtxPanelHost;
  private screen: PanelScreen = "main";
  private snapshotValue: CtxPanelSnapshot;
  private cursor = 0;
  private excludedCursor = 0;
  private excludedScroll = 0;
  private editingKey: string | null = null;
  private input: Input | null = null;
  private flash: Flash | null = null;
  private confirmReset = false;
  private _focused = false;

  constructor(host: CtxPanelHost) {
    this.host = host;
    this.snapshotValue = host.snapshot();
    if (host.initialKey) this.focusRow(host.initialKey);
  }

  get focused(): boolean {
    return this._focused;
  }

  set focused(value: boolean) {
    this._focused = value;
    if (this.input) this.input.focused = value;
  }

  invalidate(): void {
    this.input?.invalidate();
  }

  handleInput(data: string): void {
    if (this.input) {
      this.input.handleInput(data);
      this.host.requestRender();
      return;
    }

    if (this.screen === "excluded") {
      this.handleExcludedInput(data);
      return;
    }

    if (matchesKey(data, Key.escape) || matchesKey(data, "q") || matchesKey(data, "ctrl+c")) {
      this.host.done({});
      return;
    }

    if (matchesKey(data, Key.up) || matchesKey(data, "k")) {
      this.moveMain(-1);
    } else if (matchesKey(data, Key.down) || matchesKey(data, "j")) {
      this.moveMain(1);
    } else if (matchesKey(data, Key.enter) || matchesKey(data, Key.return) || matchesKey(data, Key.space)) {
      this.activateCurrent();
    } else if (matchesKey(data, "e")) {
      this.openExcluded();
    } else if (matchesKey(data, "s")) {
      this.host.done({ action: "stats" });
      return;
    } else if (matchesKey(data, "d")) {
      this.host.done({ action: "doctor" });
      return;
    } else if (matchesKey(data, "p")) {
      this.host.done({ action: "paths" });
      return;
    } else if (matchesKey(data, "r")) {
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.flash = { kind: "info", text: "Press r again to confirm statistics reset" };
      } else {
        this.confirmReset = false;
        this.host.resetStats();
        this.refresh();
        this.flash = { kind: "success", text: "Statistics ledger reset" };
      }
    } else {
      return;
    }

    this.host.requestRender();
  }

  render(width: number): string[] {
    return this.screen === "excluded" ? this.renderExcluded(width) : this.renderMain(width);
  }

  private flatRows(): CtxPanelRow[] {
    return this.snapshotValue.sections.flatMap((section) => section.rows);
  }

  private focusRow(key: string): void {
    const index = this.flatRows().findIndex((row) => row.key === key);
    if (index >= 0) this.cursor = index;
  }

  private refresh(preferredKey?: string): void {
    const currentKey = preferredKey ?? this.flatRows()[this.cursor]?.key;
    this.snapshotValue = this.host.snapshot();
    if (currentKey) this.focusRow(currentKey);
    const rows = this.flatRows();
    this.cursor = Math.max(0, Math.min(this.cursor, Math.max(0, rows.length - 1)));
    this.clampExcludedCursor();
  }

  private masterPaused(): boolean {
    return this.flatRows().find((row) => row.key === "extension.enabled")?.rawValue === "false";
  }

  private subordinatePaused(row: CtxPanelRow): boolean {
    return row.key !== "extension.enabled" && this.masterPaused();
  }

  private displayValue(row: CtxPanelRow): string {
    if (this.subordinatePaused(row) && row.kind === "toggle" && row.rawValue === "true") {
      return `${row.value} (paused)`;
    }
    return row.value;
  }

  private moveMain(delta: number): void {
    this.confirmReset = false;
    const rows = this.flatRows();
    if (!rows.length) return;
    this.cursor = (this.cursor + delta + rows.length) % rows.length;
    this.flash = null;
  }

  private activateCurrent(): void {
    const row = this.flatRows()[this.cursor];
    if (!row) return;

    if (row.kind === "screen") {
      this.openExcluded();
      return;
    }

    if (row.kind === "input") {
      this.startEdit(row.key, row.rawValue ?? "");
      return;
    }

    if (row.kind === "toggle") {
      const next = row.rawValue === "true" ? "false" : "true";
      this.applyValue(row, next);
      return;
    }

    const choices = row.choices ?? [];
    if (row.kind === "cycle" && choices.length > 0) {
      const current = Math.max(0, choices.indexOf(row.rawValue ?? ""));
      this.applyValue(row, choices[(current + 1) % choices.length] ?? choices[0] ?? "");
    }
  }

  private applyValue(row: CtxPanelRow, value: string): void {
    const error = this.host.apply(row.key, value);
    if (error) {
      this.flash = { kind: "error", text: error };
      return;
    }
    this.refresh(row.key);
    const fresh = this.flatRows().find((candidate) => candidate.key === row.key);
    this.flash = { kind: "success", text: `${row.label}: ${fresh ? this.displayValue(fresh) : value}` };
  }

  private startEdit(key: string, initialValue: string): void {
    this.editingKey = key;
    this.input = new Input();
    this.input.focused = this._focused;
    this.input.setValue(initialValue);
    // Input.setValue() intentionally preserves its previous cursor (0 for a
    // fresh Input). Move to End so a prefilled setting edits naturally.
    this.input.handleInput("\x1b[F");
    this.flash = null;

    this.input.onSubmit = (value) => {
      const row = this.flatRows().find((candidate) => candidate.key === key);
      if (!row) {
        this.cancelEdit();
        return;
      }
      const error = this.host.apply(key, value.trim());
      if (error) {
        this.flash = { kind: "error", text: error };
        this.host.requestRender();
        return;
      }
      this.input = null;
      this.editingKey = null;
      this.refresh(key);
      const fresh = this.flatRows().find((candidate) => candidate.key === key);
      this.flash = { kind: "success", text: `${row.label}: ${fresh?.value ?? value.trim()}` };
      this.host.requestRender();
    };

    this.input.onEscape = () => {
      this.cancelEdit();
      this.host.requestRender();
    };
  }

  private cancelEdit(): void {
    this.input = null;
    this.editingKey = null;
    this.flash = { kind: "info", text: "Edit cancelled" };
  }

  private openExcluded(): void {
    this.screen = "excluded";
    this.flash = null;
    this.clampExcludedCursor();
  }

  private handleExcludedInput(data: string): void {
    if (matchesKey(data, Key.escape)) {
      this.screen = "main";
      this.flash = null;
    } else if (matchesKey(data, "q") || matchesKey(data, "ctrl+c")) {
      this.host.done({});
      return;
    } else if (matchesKey(data, Key.up) || matchesKey(data, "k")) {
      this.moveExcluded(-1);
    } else if (matchesKey(data, Key.down) || matchesKey(data, "j")) {
      this.moveExcluded(1);
    } else if (matchesKey(data, "a")) {
      this.startExcludedAdd();
    } else if (matchesKey(data, Key.enter) || matchesKey(data, Key.return) || matchesKey(data, Key.delete)) {
      const tool = this.snapshotValue.excludedTools[this.excludedCursor];
      if (tool) {
        this.host.removeExcluded(tool);
        this.refresh("soft.excluded");
        this.flash = { kind: "success", text: `Removed ${tool}` };
      }
    } else {
      return;
    }

    this.host.requestRender();
  }

  private startExcludedAdd(): void {
    this.editingKey = "excluded.add";
    this.input = new Input();
    this.input.focused = this._focused;
    this.input.setValue("");
    this.flash = { kind: "info", text: "Enter a tool name (case-insensitive)" };

    this.input.onSubmit = (value) => {
      const tool = value.trim();
      const error = this.host.addExcluded(tool);
      if (error) {
        this.flash = { kind: "error", text: error };
        this.host.requestRender();
        return;
      }
      this.input = null;
      this.editingKey = null;
      this.refresh("soft.excluded");
      const index = this.snapshotValue.excludedTools.indexOf(tool.toLowerCase());
      if (index >= 0) this.excludedCursor = index;
      this.ensureExcludedVisible();
      this.flash = { kind: "success", text: `Excluded ${tool.toLowerCase()}` };
      this.host.requestRender();
    };

    this.input.onEscape = () => {
      this.cancelEdit();
      this.host.requestRender();
    };
  }

  private moveExcluded(delta: number): void {
    const tools = this.snapshotValue.excludedTools;
    if (!tools.length) return;
    this.excludedCursor = (this.excludedCursor + delta + tools.length) % tools.length;
    this.ensureExcludedVisible();
    this.flash = null;
  }

  private clampExcludedCursor(): void {
    const count = this.snapshotValue.excludedTools.length;
    this.excludedCursor = Math.max(0, Math.min(this.excludedCursor, Math.max(0, count - 1)));
    this.ensureExcludedVisible();
  }

  private ensureExcludedVisible(): void {
    if (this.excludedCursor < this.excludedScroll) this.excludedScroll = this.excludedCursor;
    if (this.excludedCursor >= this.excludedScroll + EXCLUDED_VIEW_ROWS) {
      this.excludedScroll = this.excludedCursor - EXCLUDED_VIEW_ROWS + 1;
    }
    const maxScroll = Math.max(0, this.snapshotValue.excludedTools.length - EXCLUDED_VIEW_ROWS);
    this.excludedScroll = Math.max(0, Math.min(this.excludedScroll, maxScroll));
  }

  private renderMain(width: number): string[] {
    const t = this.host.theme;
    const lines: string[] = [this.topBorder(width, "Context Saver")];
    lines.push(this.boxLine(t.fg("muted", ` ${this.snapshotValue.usageLine}`), width));

    let flatIndex = 0;
    for (const section of this.snapshotValue.sections) {
      lines.push(this.boxLine(t.fg("accent", t.bold(` ${section.title}`)), width));
      for (const row of section.rows) {
        lines.push(this.renderMainRow(row, flatIndex === this.cursor, width));
        flatIndex++;
      }
    }

    lines.push(this.boxLine(t.fg("dim", ` ${this.snapshotValue.ledgerLine}`), width));
    lines.push(this.boxLine(this.renderMessageLine(), width));
    lines.push(
      this.boxLine(
        t.fg("dim", " ↑↓/jk move · enter select · e exclusions · esc/q close"),
        width,
      ),
    );
    lines.push(this.bottomBorder(width));
    return lines;
  }

  private renderMainRow(row: CtxPanelRow, selected: boolean, width: number): string {
    const t = this.host.theme;
    const innerWidth = Math.max(1, width - 2);
    const prefix = selected ? t.fg("accent", " › ") : "   ";
    const label = selected ? t.fg("accent", row.label) : t.fg("text", row.label);

    if (this.editingKey === row.key && this.input) {
      const left = `${prefix}${label}: `;
      const available = Math.max(1, innerWidth - visibleWidth(left) - 1);
      this.input.focused = this._focused;
      const inputLine = this.input.render(available)[0] ?? "";
      return this.boxLine(`${left}${inputLine}`, width);
    }

    const value = t.fg(this.valueColor(row), this.displayValue(row));
    const left = `${prefix}${label}`;
    const gap = Math.max(1, innerWidth - visibleWidth(left) - visibleWidth(value) - 2);
    return this.boxLine(`${left}${" ".repeat(gap)}${value} `, width);
  }

  private renderExcluded(width: number): string[] {
    const t = this.host.theme;
    const tools = this.snapshotValue.excludedTools;
    const lines: string[] = [this.topBorder(width, "Excluded tools")];
    lines.push(this.boxLine(t.fg("muted", " Soft compact never trims results from these tools."), width));

    if (this.editingKey === "excluded.add" && this.input) {
      this.input.focused = this._focused;
      const inputLine = this.input.render(Math.max(1, width - 6))[0] ?? "";
      lines.push(this.boxLine(` ${t.fg("accent", "Add")}: ${inputLine}`, width));
    } else if (!tools.length) {
      lines.push(this.boxLine(t.fg("dim", " (none — press a to add one)"), width));
    } else {
      const visible = tools.slice(this.excludedScroll, this.excludedScroll + EXCLUDED_VIEW_ROWS);
      for (let i = 0; i < visible.length; i++) {
        const absoluteIndex = this.excludedScroll + i;
        const selected = absoluteIndex === this.excludedCursor;
        const prefix = selected ? t.fg("accent", " › ") : "   ";
        const text = selected ? t.fg("accent", visible[i] ?? "") : t.fg("text", visible[i] ?? "");
        lines.push(this.boxLine(`${prefix}${text}`, width));
      }
      if (tools.length > EXCLUDED_VIEW_ROWS) {
        lines.push(
          this.boxLine(
            t.fg(
              "dim",
              ` ${this.excludedScroll + 1}-${Math.min(tools.length, this.excludedScroll + EXCLUDED_VIEW_ROWS)} of ${tools.length}`,
            ),
            width,
          ),
        );
      }
    }

    lines.push(this.boxLine(this.renderMessageLine(), width));
    lines.push(this.boxLine(t.fg("dim", " ↑↓ move · enter remove · a add · esc back · q close"), width));
    lines.push(this.bottomBorder(width));
    return lines;
  }

  private renderMessageLine(): string {
    const t = this.host.theme;
    if (this.flash) {
      const color = this.flash.kind === "error" ? "error" : this.flash.kind === "success" ? "success" : "muted";
      return t.fg(color, ` ${this.flash.text}`);
    }
    if (this.editingKey) {
      const row = this.flatRows().find((candidate) => candidate.key === this.editingKey);
      return t.fg("muted", ` ${row?.inputHint ?? "Enter saves · Esc cancels"}`);
    }
    return t.fg("dim", " r reset · s stats · d doctor · p paths · changes auto-save");
  }

  private valueColor(row: CtxPanelRow): Parameters<Theme["fg"]>[0] {
    if (this.subordinatePaused(row)) return "muted";
    if (row.valueStyle) return row.valueStyle;
    if (row.key === "extension.enabled" && row.rawValue === "false") return "warning";
    if (row.kind === "toggle") return row.rawValue === "true" ? "success" : "muted";
    return "accent";
  }

  private boxLine(content: string, width: number): string {
    const t = this.host.theme;
    if (width <= 1) return truncateToWidth(content, Math.max(1, width), "", true);
    const innerWidth = Math.max(0, width - 2);
    const clipped = truncateToWidth(content, innerWidth, "…", true);
    const padded = clipped + " ".repeat(Math.max(0, innerWidth - visibleWidth(clipped)));
    return t.fg("border", "│") + padded + t.fg("border", "│");
  }

  private topBorder(width: number, title: string): string {
    const t = this.host.theme;
    if (width <= 1) return t.fg("borderAccent", "─".repeat(Math.max(1, width)));
    const innerWidth = Math.max(0, width - 2);
    const styledTitle = t.fg("accent", t.bold(` ${title} `));
    const titleWidth = Math.min(innerWidth, visibleWidth(styledTitle));
    const clippedTitle = truncateToWidth(styledTitle, titleWidth, "", true);
    const tail = "─".repeat(Math.max(0, innerWidth - visibleWidth(clippedTitle)));
    return t.fg("border", "╭") + clippedTitle + t.fg("border", `${tail}╮`);
  }

  private bottomBorder(width: number): string {
    const t = this.host.theme;
    if (width <= 1) return t.fg("border", "─".repeat(Math.max(1, width)));
    return t.fg("border", `╰${"─".repeat(Math.max(0, width - 2))}╯`);
  }
}
