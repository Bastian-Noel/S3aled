/**
 * Complete file selection for the public pages (guest link, file request): the same drop zone and the same file list as
 * "Envoyer", with paste, folders, ZIP proposal, renaming, selection and undo.
 */
import { t, tn } from "../i18n";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import { nameClipboardImages, readClipboard } from "../clipboard";
import { keyLetter } from "../design/keyboard";
import {
  buildTree, collectSelectedFiles, fileFlags, filterTree, mergeSelectedFiles, pathsBelow, renameSelectedFile,
  sortTree, totalSize, worthZipping, type SelectedFile, type TreeSort,
} from "../upload-model";
import { Dropzone, type DropzoneProps } from "./dropzone";
import { Manifest, allDirectoryPaths, toggleSelected, toggleSet } from "./manifest";
import { Toast } from "./toast";

export type ZipDecision = DropzoneProps["zipDecision"];

export function FilePicker(props: {
  files: SelectedFile[];
  onFiles: Dispatch<SetStateAction<SelectedFile[]>>;
  maxFileBytes: number | null;
  zipAllowed: boolean;
  zip: boolean;
  zipDecision: ZipDecision;
  onZip(zip: boolean, decision: ZipDecision): void;
}) {
  const { files, onFiles, zipAllowed, zipDecision, onZip } = props;
  const [picker, setPicker] = useState<"files" | "folder">("files");
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<TreeSort>("name");
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<{ message: string; undo?: SelectedFile[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const tree = useMemo(() => buildTree(files), [files]);
  const visibleTree = useMemo(() => filterTree(sortTree(tree, sort), query), [tree, sort, query]);
  const flags = useMemo(() => fileFlags(files, props.maxFileBytes), [files, props.maxFileBytes]);

  const add = (added: SelectedFile[]) => {
    if (!added.length) return;
    onFiles((current) => mergeSelectedFiles(current, added));
    setToast({ message: tn(added.length, "{count} fichier ajouté. || {count} fichiers ajoutés.", { count: added.length }) });
  };
  const clearSelection = () => { setSelectionMode(false); setSelected(new Set()); };
  const remove = (paths: string[], label?: string) => {
    const matches = (item: SelectedFile) => paths.some((path) => item.relativePath === path || item.relativePath.startsWith(`${path}/`));
    const removed = files.filter(matches);
    if (!removed.length) return;
    onFiles((current) => current.filter((item) => !matches(item)));
    clearSelection();
    setToast({
      undo: removed,
      message: label ?? (removed.length === 1 ? t("« {value} » retiré.", { value: removed[0]!.relativePath.split("/").at(-1) }) : t("{count} fichiers retirés.", { count: removed.length })),
    });
  };
  const rename = (path: string, name: string): string | null => {
    const result = renameSelectedFile(files, path, name);
    if (typeof result === "string") return result;
    onFiles(result);
    setSelected(new Set());
    return null;
  };
  const paste = async () => {
    try { add(collectSelectedFiles(await readClipboard())); }
    catch (caught) { setToast({ message: caught instanceof Error ? caught.message : t("Accès au presse-papiers refusé.") }); }
  };
  const onInput = (event: ChangeEvent<HTMLInputElement>) => {
    // Copy first: clearing the input empties its live list.
    if (event.target.files?.length) add(collectSelectedFiles([...event.target.files]));
    event.target.value = "";
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? 8000 : 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  // Same rule as "Envoyer": many small files switch the ZIP on by itself; a choice made by the visitor is kept.
  useEffect(() => {
    if (zipDecision === "zip" || zipDecision === "separate" || (files.length && zipDecision === "ask")) return;
    const auto = zipAllowed && worthZipping(files.map((item) => item.file.size));
    const decision = auto ? "auto" : null;
    if (decision !== zipDecision) onZip(auto, decision);
  }, [files, zipAllowed, zipDecision, onZip]);

  const live = useRef({ add, removeSelected: () => remove([...selected]), hasSelection: selected.size > 0 });
  live.current = { add, removeSelected: () => remove([...selected]), hasSelection: selected.size > 0 };
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (!event.clipboardData?.files.length) return;
      event.preventDefault();
      live.current.add(collectSelectedFiles(nameClipboardImages(event.clipboardData.files)));
    };
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true']");
      if ((event.ctrlKey || event.metaKey) && !event.altKey && keyLetter(event) === "o") { event.preventDefault(); fileInput.current?.click(); }
      else if ((event.key === "Delete" || event.key === "Backspace") && !typing && live.current.hasSelection) { event.preventDefault(); live.current.removeSelected(); }
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onKey); };
  }, []);

  const undo = toast?.undo;
  return (
    <div className="file-picker">
      <Dropzone
        dragAllowed
        fileAllowed
        fileCount={files.length}
        folderAllowed
        invalid={false}
        onDrop={(event) => {
          event.preventDefault();
          event.currentTarget.classList.remove("dragover");
          add(collectSelectedFiles([...event.dataTransfer.files]));
        }}
        onPaste={() => void paste()}
        onPick={() => (picker === "folder" ? folderInput : fileInput).current?.click()}
        onResetZip={() => onZip(false, "ask")}
        onZip={(value) => onZip(value, value ? "zip" : "separate")}
        pasteAllowed
        picker={picker}
        setPicker={setPicker}
        zipActive={props.zip}
        zipAllowed={zipAllowed}
        zipDecision={zipDecision}
      />
      {files.length > 0 && <Manifest
        bytes={totalSize(files)}
        collapsed={collapsed}
        fileCount={files.length}
        filePickerAllowed
        flags={flags}
        folderPickerAllowed
        onAddFile={() => fileInput.current?.click()}
        onAddFolder={() => folderInput.current?.click()}
        onCancelSelection={clearSelection}
        onClear={() => remove(files.map((item) => item.relativePath), tn(files.length, "Liste vidée ({count} fichier). || Liste vidée ({count} fichiers).", { count: files.length }))}
        onCollapseAll={() => setCollapsed(new Set(allDirectoryPaths(tree)))}
        onQuery={setQuery}
        onRemove={(path) => remove([path])}
        onRemoveSelected={() => remove([...selected])}
        onRemoveSystem={() => remove([...flags].filter(([, list]) => list.includes("system")).map(([path]) => path), t("Fichiers système retirés."))}
        onRename={rename}
        onSelectAll={() => { setSelectionMode(true); setSelected(new Set(files.map((item) => item.relativePath))); }}
        onSort={setSort}
        onToggleFolder={(path) => setCollapsed((current) => toggleSet(current, path))}
        onTogglePath={(node) => setSelected((current) => toggleSelected(current, pathsBelow(node)))}
        onToggleSelection={() => { if (selectionMode) setSelected(new Set()); setSelectionMode((value) => !value); }}
        query={query}
        selected={selected}
        selectionMode={selectionMode}
        sort={sort}
        title={t("VOS FICHIERS")}
        tree={tree}
        visibleTree={visibleTree}
      />}
      {toast && <Toast message={toast.message} {...(undo ? { action: { label: t("Annuler"), onClick: () => { onFiles((current) => mergeSelectedFiles(current, undo)); setToast(null); } } } : {})} />}
      <input hidden multiple onChange={onInput} ref={fileInput} type="file" />
      <input hidden multiple onChange={onInput} ref={folderInput} type="file" {...({ webkitdirectory: "" } as Record<string, string>)} />
    </div>
  );
}
