import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type { BrowserFileInput, FileTreeNode } from "./types.js";

export function normalizeRelativePath(value: string): string {
  const segments = value.replaceAll("\\", "/").split("/")
    .map((segment) => segment.normalize("NFKC").trim())
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .map((segment) => segment.replace(/[\0\r\n]/g, "_").slice(0, 255));
  return segments.join("/").slice(0, 4096) || "file";
}

export function collectBrowserFiles(files: Iterable<File>): BrowserFileInput[] {
  const used = new Set<string>();
  return [...files].map((file) => {
    const raw = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    let path = normalizeRelativePath(raw);
    let suffix = 2;
    while (used.has(path)) {
      const dot = path.lastIndexOf(".");
      const base = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path;
      const extension = dot > path.lastIndexOf("/") ? path.slice(dot) : "";
      path = `${base} (${suffix})${extension}`;
      suffix += 1;
    }
    used.add(path);
    return { file, relativePath: path };
  });
}

export function buildFileTree(files: BrowserFileInput[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  for (const item of files) {
    const segments = item.relativePath.split("/");
    let level = root;
    let currentPath = "";
    for (let index = 0; index < segments.length; index += 1) {
      const name = segments[index]!;
      currentPath = currentPath ? `${currentPath}/${name}` : name;
      const isFile = index === segments.length - 1;
      let node = level.find((entry) => entry.name === name && entry.kind === (isFile ? "file" : "directory"));
      if (!node) {
        node = { name, path: currentPath, kind: isFile ? "file" : "directory", sizeBytes: isFile ? item.file.size : 0, ...(!isFile ? { children: [] } : {}) };
        level.push(node);
      }
      if (!isFile) level = node.children!;
    }
  }
  const sum = (nodes: FileTreeNode[]): number => nodes.reduce((total, node) => {
    if (node.kind === "directory") node.sizeBytes = sum(node.children ?? []);
    return total + node.sizeBytes;
  }, 0);
  sum(root);
  return root;
}

export async function createZipArchive(
  files: BrowserFileInput[],
  options: { level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<File> {
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  let done = 0;
  const chunks: Uint8Array[] = [];
  const completion = new Promise<void>((resolve, reject) => {
    const archive = new Zip((error, data, final) => {
      if (error) { reject(error); return; }
      chunks.push(data.slice());
      if (final) resolve();
    });
    void (async () => {
      try {
        for (const item of files) {
          options.signal?.throwIfAborted();
          const entry = (options.level ?? 0) === 0
            ? new ZipPassThrough(item.relativePath)
            : new ZipDeflate(item.relativePath, { level: options.level ?? 6 });
          archive.add(entry);
          const reader = item.file.stream().getReader();
          while (true) {
            options.signal?.throwIfAborted();
            const result = await reader.read();
            if (result.done) break;
            entry.push(result.value, false);
            done += result.value.byteLength;
            options.onProgress?.(done, total);
          }
          entry.push(new Uint8Array(0), true);
        }
        archive.end();
      } catch (error) {
        archive.terminate();
        reject(error);
      }
    })();
  });
  await completion;
  return new File(chunks.map((chunk) => chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer), `s3aled-${Date.now()}.zip`, { type: "application/zip" });
}
