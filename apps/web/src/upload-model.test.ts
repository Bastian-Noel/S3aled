import { describe, expect, it } from "vitest";
import {
  buildTree,
  fileFlags,
  filterTree,
  isSystemFile,
  renameSelectedFile,
  sortTree,
  collectSelectedFiles,
  formatSize,
  mergeSelectedFiles,
  pathsBelow,
  totalSize,
} from "./upload-model.js";

function browserFile(path: string, content: string) {
  const file = new File([content], path.split("/").at(-1)!, {
    type: "text/plain",
  });
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

describe("upload selection model", () => {
  it("normalizes paths and disambiguates duplicate names", () => {
    const selected = collectSelectedFiles([
      browserFile("folder\\file.txt", "one"),
      browserFile("folder/file.txt", "two"),
    ]);
    expect(selected.map((item) => item.relativePath)).toEqual([
      "folder/file.txt",
      "folder/file (2).txt",
    ]);
  });
  it("builds a sorted tree with aggregate sizes", () => {
    const selected = collectSelectedFiles([
      browserFile("z.txt", "z"),
      browserFile("folder/b.txt", "bb"),
      browserFile("folder/a.txt", "aaa"),
    ]);
    const tree = buildTree(selected);
    expect(tree.map((node) => node.path)).toEqual(["folder", "z.txt"]);
    expect(tree[0]?.sizeBytes).toBe(5);
    expect(pathsBelow(tree[0]!)).toEqual(["folder/a.txt", "folder/b.txt"]);
    expect(totalSize(selected)).toBe(6);
  });

  it("deduplicates identical path and size pairs", () => {
    const current = collectSelectedFiles([browserFile("same.txt", "one")]);
    const added = collectSelectedFiles([browserFile("same.txt", "two")]);
    expect(mergeSelectedFiles(current, added)).toHaveLength(1);
  });

  it("formats display sizes", () => {
    expect(formatSize(0)).toBe("0 o");
    expect(formatSize(199)).toBe("199 o");
    expect(formatSize(1024)).toBe("1,0 Ko");
    expect(formatSize(1024 ** 3)).toBe("1,00 Go");
  });
});

describe("file list helpers", () => {
  const item = (relativePath: string, size: number) => ({ file: new File([new Uint8Array(size)], relativePath.split("/").at(-1)!), relativePath });

  it("flags empty, oversized, system and duplicate files", () => {
    const flags = fileFlags([
      item("a/.DS_Store", 4),
      item("a/photo.jpg", 10),
      item("a/photo (2).jpg", 10),
      item("b/photo.jpg", 10),
      item("empty.txt", 0),
      item("big.bin", 50),
    ], 40);
    expect(flags.get("a/.DS_Store")).toEqual(["system"]);
    expect(flags.get("a/photo.jpg")).toEqual(["duplicate"]);
    expect(flags.get("a/photo (2).jpg")).toEqual(["duplicate"]);
    expect(flags.get("b/photo.jpg")).toBeUndefined();
    expect(flags.get("empty.txt")).toEqual(["empty"]);
    expect(flags.get("big.bin")).toEqual(["too-large"]);
    expect(isSystemFile("._resource")).toBe(true);
  });

  it("renames within the folder and refuses collisions and separators", () => {
    const files = [item("dir/a.txt", 1), item("dir/b.txt", 1)];
    const renamed = renameSelectedFile(files, "dir/a.txt", "c.txt");
    expect(Array.isArray(renamed) && renamed.map((entry) => entry.relativePath)).toEqual(["dir/c.txt", "dir/b.txt"]);
    expect(renameSelectedFile(files, "dir/a.txt", "B.txt")).toBe("Un fichier porte déjà ce nom dans ce dossier.");
    expect(renameSelectedFile(files, "dir/a.txt", "x/y")).toMatch(/ne peut pas contenir/);
    expect(renameSelectedFile(files, "dir/a.txt", "  ")).toMatch(/vide/);
  });

  it("sorts by size and filters while keeping parent folders", () => {
    const tree = buildTree([item("docs/rapport été.pdf", 5), item("docs/notes.txt", 50), item("z.bin", 1)]);
    const bySize = sortTree(tree, "size");
    expect(bySize[0]!.children.map((node) => node.name)).toEqual(["notes.txt", "rapport été.pdf"]);
    const filtered = filterTree(tree, "ete");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.children.map((node) => node.name)).toEqual(["rapport été.pdf"]);
  });
});
