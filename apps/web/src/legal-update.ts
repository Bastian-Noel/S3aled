/**
 * Offers what changed in a proposed text without touching the operator's own: only lines still as proposed are replaced,
 * and what was typed between brackets is carried over. Nothing here saves: the screen shows the result and asks.
 */
import { t } from "./i18n";
/** « [À compléter : … ] », in the language of the page or in the two a text is most often first written in. */
export const FILL = String.raw`\[(?:${[...new Set([t("À compléter"), "À compléter", "To complete"])].join("|")})[^\]]*\]`;
const VALUE = String.raw`\{\{\s*[a-z-]+\s*\}\}`;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

export interface DiffLine { kind: "same" | "add" | "remove"; text: string }
/** Longest common lines: these texts hold at most a few hundred. */
export function diffLines(before: string[], after: string[]): DiffLine[] {
  const size = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--)
    size[i]![j] = before[i] === after[j] ? size[i + 1]![j + 1]! + 1 : Math.max(size[i + 1]![j]!, size[i]![j + 1]!);
  const result: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) { result.push({ kind: "same", text: before[i]! }); i++; j++; }
    else if (i < before.length && (j === after.length || size[i + 1]![j]! >= size[i]![j + 1]!)) result.push({ kind: "remove", text: before[i++]! });
    else result.push({ kind: "add", text: after[j++]! });
  }
  return result;
}

/** What was typed in place of each bracket of a proposed line, or null when the line was rewritten. */
export function typedIn(line: string, model: string, valuesToo: boolean): Map<string, string> | null {
  const marks = model.match(new RegExp(valuesToo ? `${FILL}|${VALUE}` : FILL, "gu")) ?? [];
  if (!marks.length) return line === model ? new Map() : null;
  const around = model.split(new RegExp(valuesToo ? `${FILL}|${VALUE}` : FILL, "u"));
  // A line made only of brackets looks like any other line: too little to recognise it.
  if (around.join("").replace(/[^\p{L}]/gu, "").length < 4) return line === model ? new Map() : null;
  const found = new RegExp(`^${around.map(escape).join("(.*?)")}$`, "u").exec(line);
  return found && new Map(marks.map((mark, index) => [mark, found[index + 1]!]));
}
const carry = (line: string, typed: Map<string, string>) => [...typed].reduce((text, [mark, value]) => (mark.startsWith("[") ? text.replace(mark, () => value) : text), line);

export interface Proposal { text: string; /** Changed lines that could not be placed: the operator rewrote that passage. */ left: string[] }

export function proposeUpdate(text: string, model: string | undefined, next: string): Proposal {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const target = next.split("\n");
  if (model === undefined) return { text: withLiveValues(lines, target).join("\n"), left: [] };
  const steps = diffLines(model.split("\n"), target);
  const left: string[] = [];
  let from = 0;
  for (let index = 0; index < steps.length;) {
    if (steps[index]!.kind === "same") {
      const at = lines.findIndex((line, position) => position >= from && line.trim() !== "" && typedIn(line, steps[index]!.text, false) !== null);
      if (at >= 0) from = at + 1;
      index++; continue;
    }
    const removed: string[] = [], added: string[] = [];
    for (; index < steps.length && steps[index]!.kind !== "same"; index++) (steps[index]!.kind === "add" ? added : removed).push(steps[index]!.text);
    const at = removed.length ? findRun(lines, removed, from) : anchored(steps, index - added.length, lines, from) ? from : -1;
    if (at < 0) { left.push(...added.filter((line) => line.trim())); continue; }
    const typed = new Map(removed.flatMap((line, offset) => [...typedIn(lines[at + offset]!, line, false)!]));
    const put = added.map((line) => carry(line, typed));
    lines.splice(at, removed.length, ...put);
    from = at + put.length;
  }
  return { text: lines.join("\n"), left };
}

function findRun(lines: string[], run: string[], from: number): number {
  const fits = (at: number) => at + run.length <= lines.length && run.every((line, offset) => typedIn(lines[at + offset]!, line, false) !== null);
  for (let at = from; at < lines.length; at++) if (fits(at)) return at;
  return -1;
}
/** An addition goes after the line it follows in the proposed text, if the operator still has that line. */
function anchored(steps: DiffLine[], start: number, lines: string[], from: number): boolean {
  let previous = start - 1;
  while (previous >= 0 && (steps[previous]!.kind !== "same" || !steps[previous]!.text.trim())) previous--;
  if (previous < 0) return true;
  return from > 0 && typedIn(lines[from - 1]!, steps[previous]!.text, false) !== null;
}

/** A text of unknown origin: durations and names once copied become live values, and whole missing sections are added. */
function withLiveValues(lines: string[], target: string[]): string[] {
  const live = target.filter((line) => new RegExp(VALUE, "u").test(line));
  const result = lines.map((line) => {
    for (const model of live) { const typed = typedIn(line, model, true); if (typed && line !== model) return carry(model, typed); }
    return line;
  });
  const headings = target.filter((line) => line.startsWith("## "));
  if (!headings.some((heading) => result.includes(heading))) return result;
  headings.forEach((heading, index) => {
    if (result.includes(heading)) return;
    const start = target.indexOf(heading);
    const end = target.findIndex((line, position) => position > start && line.startsWith("## "));
    const section = target.slice(start, end < 0 ? undefined : end);
    const following = headings.slice(index + 1).map((item) => result.indexOf(item)).find((at) => at >= 0);
    if (following === undefined) result.push("", ...section); else result.splice(following, 0, ...section);
  });
  return result;
}
