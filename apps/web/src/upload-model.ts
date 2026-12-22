import { byteUnits, intlLocale, t } from "./i18n";
import type { BrowserFileInput } from "@s3aled/upload-client";

export type SelectedFile = BrowserFileInput;

export interface TreeNode {
  name: string;
  path: string;
  kind: "file" | "directory";
  sizeBytes: number;
  children: TreeNode[];
}

export function collectSelectedFiles(files: FileList | File[]): SelectedFile[] {
  const used = new Set<string>();
  return Array.from(files).map((file) => {
    const original = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    let relativePath = normalizePath(original);
    let suffix = 2;
    while (used.has(relativePath)) {
      const dot = relativePath.lastIndexOf(".");
      const slash = relativePath.lastIndexOf("/");
      const stem = dot > slash ? relativePath.slice(0, dot) : relativePath;
      const extension = dot > slash ? relativePath.slice(dot) : "";
      relativePath = `${stem} (${suffix})${extension}`;
      suffix += 1;
    }
    used.add(relativePath);
    return { file, relativePath };
  });
}

export function mergeSelectedFiles(current: SelectedFile[], added: SelectedFile[]): SelectedFile[] {
  const existing = new Set(current.map((item) => `${item.relativePath}:${item.file.size}`));
  return [...current, ...added.filter((item) => {
    const key = `${item.relativePath}:${item.file.size}`;
    if (existing.has(key)) return false;
    existing.add(key);
    return true;
  })];
}

export function buildTree(files: SelectedFile[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", kind: "directory", sizeBytes: 0, children: [] };
  for (const item of files) {
    const segments = item.relativePath.split("/");
    let parent = root;
    let path = "";
    segments.forEach((name, index) => {
      path = path ? `${path}/${name}` : name;
      const kind = index === segments.length - 1 ? "file" as const : "directory" as const;
      let node = parent.children.find((candidate) => candidate.name === name && candidate.kind === kind);
      if (!node) {
        node = { name, path, kind, sizeBytes: kind === "file" ? item.file.size : 0, children: [] };
        parent.children.push(node);
      }
      parent = node;
    });
  }
  const sum = (node: TreeNode): number => {
    if (node.kind === "file") return node.sizeBytes;
    node.sizeBytes = node.children.reduce((total, child) => total + sum(child), 0);
    node.children.sort((left, right) => Number(right.kind === "directory") - Number(left.kind === "directory") || left.name.localeCompare(right.name, intlLocale()));
    return node.sizeBytes;
  };
  sum(root);
  return root.children;
}

export function pathsBelow(node: TreeNode): string[] {
  return node.kind === "file" ? [node.path] : node.children.flatMap(pathsBelow);
}

export function totalSize(files: SelectedFile[]): number {
  return files.reduce((total, item) => total + item.file.size, 0);
}

export function formatSize(bytes: number): string {
  const units = byteUnits();
  if (bytes <= 0) return `0 ${units[0]}`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  // Bytes are whole numbers: "199 o", never "199,0 o".
  const decimals = unit === 0 ? 0 : unit >= 3 ? 2 : unit === 2 ? 0 : 1;
  return `${value.toLocaleString(intlLocale(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false })} ${units[unit]}`;
}

/**
 * One money/credit format for the whole page: "0,01 €" for an ISO currency, "12 crédits" otherwise.
 * Replaces the mix of "0.01 EUR" and "0,00 € EUR" that appeared side by side.
 */
export function formatAmount(value: number | null, unitLabel: string): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (/^[A-Z]{3}$/.test(unitLabel)) {
    try {
      return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: unitLabel }).format(value);
    } catch {
      // Unknown ISO code: fall through to the plain format.
    }
  }
  return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 }).format(value)} ${unitLabel}`;
}

/** Files shown by the « ?preview= » pages of the development server. */
export function demoFiles(): SelectedFile[] {
  const entries = [
    ["Sample/README.txt", "Sample file.\n"],
    ["Sample/Data/contacts.csv", "name,team\nAlice,Design\nBob,Engineering\n"],
    ["Sample/config.json", "{}\n"],
  ] as const;
  return entries.map(([relativePath, content]) => ({
    file: new File([content], relativePath.split("/").at(-1)!, { type: mimeForName(relativePath) }),
    relativePath,
  }));
}

function normalizePath(value: string): string {
  return value.replaceAll("\\", "/").split("/").filter((segment) => segment && segment !== "." && segment !== "..").join("/") || t("fichier");
}

function mimeForName(name: string): string {
  if (name.endsWith(".txt")) return "text/plain";
  if (name.endsWith(".csv")) return "text/csv";
  if (name.endsWith(".json")) return "application/json";
  if (name.endsWith(".pdf")) return "application/pdf";
  if (/\.(jpg|jpeg)$/i.test(name)) return "image/jpeg";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".mp4")) return "video/mp4";
  if (name.endsWith(".mov")) return "video/quicktime";
  return "application/octet-stream";
}

/* ---- File list helpers: problem flags, rename, sort, filter ---------------------------------- */

export type FileFlag = "empty" | "duplicate" | "too-large" | "system";

const SYSTEM_FILE_NAMES = new Set([".ds_store", "thumbs.db", "desktop.ini", "ehthumbs.db", ".localized"]);

/** OS metadata files nobody means to share (macOS/Windows folder leftovers, AppleDouble "._x" files). */
export function isSystemFile(name: string): boolean {
  const lower = name.toLowerCase();
  return SYSTEM_FILE_NAMES.has(lower) || lower.startsWith("._");
}

/**
 * Problems worth showing on a row. "duplicate" = same file name (case-insensitive, extension included) in the same
 * folder after the automatic " (2)" suffix is ignored — usually the same file added twice.
 */
export function fileFlags(files: SelectedFile[], maxFileBytes: number | null): Map<string, FileFlag[]> {
  const flags = new Map<string, FileFlag[]>();
  const add = (path: string, flag: FileFlag) => flags.set(path, [...(flags.get(path) ?? []), flag]);
  const groups = new Map<string, string[]>();
  for (const item of files) {
    const name = item.relativePath.split("/").at(-1) ?? item.relativePath;
    if (item.file.size === 0) add(item.relativePath, "empty");
    if (maxFileBytes !== null && item.file.size > maxFileBytes) add(item.relativePath, "too-large");
    if (isSystemFile(name)) add(item.relativePath, "system");
    const folder = item.relativePath.slice(0, item.relativePath.length - name.length);
    const key = `${folder}${name.replace(/ \(\d+\)(?=\.[^.]*$|$)/, "").toLowerCase()}:${item.file.size}`;
    groups.set(key, [...(groups.get(key) ?? []), item.relativePath]);
  }
  for (const paths of groups.values()) if (paths.length > 1) paths.forEach((path) => add(path, "duplicate"));
  return flags;
}

/** Renames one file in place (same folder). Returns an error message instead when the name is not usable. */
export function renameSelectedFile(files: SelectedFile[], path: string, newName: string): SelectedFile[] | string {
  const name = newName.trim();
  if (!name) return t("Le nom ne peut pas être vide.");
  if (/[/\\]/.test(name)) return t("Le nom ne peut pas contenir / ou \\.");
  if (name === "." || name === "..") return t("Ce nom n’est pas valide.");
  const slash = path.lastIndexOf("/");
  const target = `${slash >= 0 ? path.slice(0, slash + 1) : ""}${name}`;
  if (target === path) return files;
  if (files.some((item) => item.relativePath.toLowerCase() === target.toLowerCase() && item.relativePath !== path))
    return t("Un fichier porte déjà ce nom dans ce dossier.");
  return files.map((item) => (item.relativePath === path ? { file: item.file, relativePath: target } : item));
}

export type TreeSort = "name" | "size";

/** Folders first, then by name or by decreasing size (recursively, without mutating the input). */
export function sortTree(nodes: TreeNode[], sort: TreeSort): TreeNode[] {
  return [...nodes]
    .sort((left, right) =>
      Number(right.kind === "directory") - Number(left.kind === "directory")
      || (sort === "size" ? right.sizeBytes - left.sizeBytes : 0)
      || left.name.localeCompare(right.name, intlLocale(), { numeric: true }))
    .map((node) => (node.kind === "directory" ? { ...node, children: sortTree(node.children, sort) } : node));
}

/** Keeps files whose path contains the query (case/accent-insensitive) and the folders leading to them. */
export function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const needle = normalizeForSearch(query.trim());
  if (!needle) return nodes;
  return nodes.flatMap((node) => {
    if (node.kind === "file") return normalizeForSearch(node.path).includes(needle) ? [node] : [];
    const children = filterTree(node.children, query);
    return children.length ? [{ ...node, children }] : [];
  });
}

function normalizeForSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const AUTO_ZIP_MIN_FILES = 10;
const AUTO_ZIP_SMALL_FILE_BYTES = 2 * 1024 * 1024;
/** Many small files travel better as one archive: the ZIP is then switched on by itself. */
export function worthZipping(sizes: number[]): boolean {
  return sizes.length >= AUTO_ZIP_MIN_FILES && median(sizes) <= AUTO_ZIP_SMALL_FILE_BYTES;
}
function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
