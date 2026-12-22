/**
 * List of the chosen files: folder tree, selection, sorting, filter, renaming. Shared by "Envoyer" and by the public
 * pages (guest link, file request).
 */
import { rich, t, tn } from "../i18n";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CursorTarget } from "../app-shell";
import { GooeyPill } from "../design/gooey";
import { formatSize, pathsBelow, type FileFlag, type TreeNode, type TreeSort } from "../upload-model";
import { fileIconName, GlyphIcon, Icon } from "./icon";

export function Manifest(props: {
  title?: string;
  tree: TreeNode[];
  fileCount: number;
  bytes: number;
  selectionMode: boolean;
  selected: Set<string>;
  collapsed: Set<string>;
  filePickerAllowed: boolean;
  folderPickerAllowed: boolean;
  onToggleSelection(): void;
  onSelectAll(): void;
  onCancelSelection(): void;
  onRemoveSelected(): void;
  onTogglePath(node: TreeNode): void;
  onToggleFolder(path: string): void;
  onCollapseAll(): void;
  onRemove(path: string): void;
  onAddFile(): void;
  onAddFolder(): void;
  onClear(): void;
  visibleTree: TreeNode[];
  flags: Map<string, FileFlag[]>;
  sort: TreeSort;
  query: string;
  onSort(sort: TreeSort): void;
  onQuery(query: string): void;
  onRename(path: string, name: string): string | null;
  onRemoveSystem(): void;
}) {
  const flagCounts = { empty: 0, duplicate: 0, "too-large": 0, system: 0 } as Record<FileFlag, number>;
  for (const list of props.flags.values()) for (const flag of list) flagCounts[flag] += 1;
  const searchable = props.fileCount > 20;
  return (
    <section className="manifest reveal is-visible">
      <header className="manifest-header">
        <div>
          <span className="eyebrow mono">{props.title ?? t("CONTENU DU PARTAGE")}</span>
          <h2>
            {tn(props.fileCount, "{fileCount} fichier · {bytes} || {fileCount} fichiers · {bytes}", { fileCount: props.fileCount, bytes: formatSize(props.bytes) })}
          </h2>
        </div>
        <div className="manifest-tools">
          <button
            className={`tool-button ${props.selectionMode ? "armed" : ""}`}
            data-cursor={props.selectionMode ? "remove" : "select"}
            data-cursor-icon={props.selectionMode ? "−" : "+"}
            data-cursor-label={props.selectionMode ? t("Quitter") : t("Sélectionner")}
            onClick={props.onToggleSelection}
            type="button"
          >
            <span><GlyphIcon glyph={props.selectionMode ? t("×") : "☑"} /></span>
            <b>{props.selectionMode ? t("Quitter") : t("Sélectionner")}</b>
          </button>
          <button
            className="tool-button"
            data-cursor="open"
            data-cursor-icon="−"
            data-cursor-label={t("Tout rabattre")}
            onClick={props.onCollapseAll}
            type="button"
          >
            <span><Icon name="chevron-up" /></span>
            <b>{t("Tout rabattre")}</b>
          </button>
          <button
            className="tool-button"
            data-cursor="add"
            data-cursor-icon="+"
            data-cursor-label={t("Ajouter un fichier")}
            aria-keyshortcuts="Control+O"
            onClick={props.onAddFile}
            type="button"
          >
            <span><Icon name="file-plus" /></span>
            <b>{t("Ajouter un fichier")}</b>
          </button>
          {props.folderPickerAllowed && (
            <button
              className="tool-button"
              data-cursor="add"
              data-cursor-icon="+"
              data-cursor-label={t("Ajouter un dossier")}
              onClick={props.onAddFolder}
              type="button"
            >
              <span><Icon name="folder-plus" /></span>
              <b>{t("Ajouter un dossier")}</b>
            </button>
          )}
          <CursorTarget
            interaction={{
              intent: "delete",
              icon: "trash",
              label: t("Tout vider"),
            }}
          >
            <button
              className="tool-button clear-all"
              onClick={props.onClear}
              type="button"
            >
              <span>
                <TrashIcon />
              </span>
              <b>{t("Tout vider")}</b>
            </button>
          </CursorTarget>
        </div>
      </header>
      {props.selected.size > 0 && (
        <div className="selection-actions">
          <span className="selection-count">
            {rich(t("<0>{count}</0> élément(s) sélectionné(s)", { count: props.selected.size }), [(text) => <b>{text}</b>])}
          </span>
          <div className="selection-buttons">
            <button
              data-cursor="select"
              data-cursor-icon="+"
              data-cursor-label={t("Tout sélectionner")}
              onClick={props.onSelectAll}
              type="button"
            >
              {t("Tout sélectionner")}
            </button>
            <button
              data-cursor="remove"
              data-cursor-icon="−"
              data-cursor-label={t("Annuler")}
              onClick={props.onCancelSelection}
              type="button"
            >
              {t("Annuler")}
            </button>
            <button
              className="remove-selection"
              data-cursor="delete"
              data-cursor-icon="trash"
              data-cursor-label={t("Retirer")}
              aria-keyshortcuts="Delete"
              onClick={props.onRemoveSelected}
              type="button"
            >
              {t("Retirer")}
            </button>
          </div>
        </div>
      )}
      {(flagCounts.empty + flagCounts.duplicate + flagCounts["too-large"] + flagCounts.system) > 0 && (
        <div className="file-flags-summary" role="status">
          <Icon name="alert" />
          <span>
            {[
              flagCounts["too-large"] && t("{flagCounts} trop volumineux", { flagCounts: flagCounts["too-large"] }),
              flagCounts.empty && tn(flagCounts.empty, "{empty} vide || {empty} vides", { empty: flagCounts.empty }),
              flagCounts.duplicate && t("{duplicate} en double", { duplicate: flagCounts.duplicate }),
              flagCounts.system && tn(flagCounts.system, "{system} fichier système || {system} fichiers système", { system: flagCounts.system }),
            ].filter(Boolean).join(" · ")}
          </span>
          {flagCounts.system > 0 && (
            <button data-cursor="delete" data-cursor-icon="trash" data-cursor-label={t("Retirer")} onClick={props.onRemoveSystem} type="button">
              {t("Retirer les fichiers système")}
            </button>
          )}
        </div>
      )}
      <div className="file-list-toolbar">
        {searchable && (
          <label className="file-search">
            <Icon name="search" />
            <input
              aria-label={t("Filtrer les fichiers")}
              onChange={(event) => props.onQuery(event.target.value)}
              placeholder={t("Filtrer par nom…")}
              type="search"
              value={props.query}
            />
          </label>
        )}
        <div className="file-sort ds-segmented" role="group" aria-label={t("Trier")}>
          <GooeyPill watch={props.sort} />
          {(["name", "size"] as const).map((mode) => (
            <button
              aria-pressed={props.sort === mode}
              className={props.sort === mode ? "selected" : ""}
              key={mode}
              onClick={() => props.onSort(mode)}
              type="button"
            >
              {mode === "name" ? t("Nom") : t("Taille")}
            </button>
          ))}
        </div>
        <small className="file-list-hint">{t("Double-cliquez sur un nom pour le renommer")}</small>
      </div>
      <div
        aria-label={t("Arborescence des fichiers")}
        className={`file-tree ${props.selectionMode ? "selection-armed" : ""}`}
      >
        {props.visibleTree.map((node) => (
          <TreeBranch key={node.path} node={node} depth={0} totalBytes={props.bytes} {...props} />
        ))}
        {props.visibleTree.length === 0 && <p className="file-tree-empty">{t("Aucun fichier ne correspond à « {query} ».", { query: props.query })}</p>}
      </div>
    </section>
  );
}

function TreeBranch(props: {
  node: TreeNode;
  depth: number;
  selectionMode: boolean;
  selected: Set<string>;
  collapsed: Set<string>;
  onTogglePath(node: TreeNode): void;
  onToggleFolder(path: string): void;
  onRemove(path: string): void;
  totalBytes: number;
  flags: Map<string, FileFlag[]>;
  onRename(path: string, name: string): string | null;
}) {
  const { node } = props;
  const [editing, setEditing] = useState(false);
  /** A single click on a file selects it after a short delay, so a double-click (rename) can cancel it. */
  const clickTimer = useRef<number | null>(null);
  useEffect(() => () => { if (clickTimer.current !== null) window.clearTimeout(clickTimer.current); }, []);
  const [renameError, setRenameError] = useState<string | null>(null);
  const rowFlags = node.kind === "file" ? (props.flags.get(node.path) ?? []) : [];
  const share = props.totalBytes > 0 ? node.sizeBytes / props.totalBytes : 0;
  const commitRename = (value: string) => {
    const error = props.onRename(node.path, value);
    setRenameError(error);
    if (!error) setEditing(false);
  };
  const leafPaths = pathsBelow(node);
  const selectedCount = leafPaths.filter((path) =>
    props.selected.has(path),
  ).length;
  const selection =
    selectedCount === 0
      ? "none"
      : selectedCount === leafPaths.length
        ? "full"
        : "partial";
  const closed = node.kind === "directory" && props.collapsed.has(node.path);
  const rowLabel = props.selectionMode
    ? selection === "full"
      ? t("Désélectionner")
      : t("Sélectionner")
    : node.kind === "directory"
      ? closed
        ? t("Ouvrir")
        : t("Rabattre")
      : t("Sélectionner");
  const rowIcon = props.selectionMode
    ? selection === "full"
      ? "−"
      : "+"
    : node.kind === "directory"
      ? closed
        ? "→"
        : "−"
      : "+";
  return (
    <div className="tree-branch" data-path={node.path}>
      <div
        className={`file-row ${node.kind === "directory" ? "folder" : "file"} ${selection === "full" ? "selected" : selection === "partial" ? "partial" : ""} ${!closed && node.kind === "directory" ? "open" : ""}`}
        data-cursor={
          props.selectionMode || node.kind === "file" ? "select" : "open"
        }
        data-cursor-icon={rowIcon}
        data-cursor-label={rowLabel}
        data-cursor-ring="free"
        style={{ "--depth": props.depth, "--share": share.toFixed(4) } as CSSProperties}
        tabIndex={0}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button, input")) return;
          // The second click of a double-click (rename) must not toggle the row back and forth.
          if (event.detail > 1) return;
          if (node.kind === "file" && !props.selectionMode) {
            if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
            clickTimer.current = window.setTimeout(() => { clickTimer.current = null; props.onTogglePath(node); }, 230);
            return;
          }
          props.selectionMode || node.kind === "file"
            ? props.onTogglePath(node)
            : props.onToggleFolder(node.path);
        }}
      >
        <button
          aria-label={selection === "full" ? t("Désélectionner {name}", { name: node.name }) : t("Sélectionner {name}", { name: node.name })}
          className={`file-check ${selection === "full" ? "checked" : selection === "partial" ? "partial" : ""}`}
          data-cursor="select"
          data-cursor-icon={selection === "full" ? "−" : "+"}
          data-cursor-label={
            selection === "full" ? t("Désélectionner") : t("Sélectionner")
          }
          data-cursor-ring="free"
          onClick={() => props.onTogglePath(node)}
          type="button"
        >
          {selection === "full" ? <Icon name="check" /> : selection === "partial" ? <Icon name="minus" /> : null}
        </button>
        <span className={`file-type ${node.kind === "directory" ? "is-folder" : ""}`}>
          <Icon name={node.kind === "directory" ? "folder" : fileIconName(node.name)} />
        </span>
        <div className="file-copy">
          {editing ? (
            <input
              aria-invalid={Boolean(renameError)}
              aria-label={t("Nouveau nom pour {name}", { name: node.name })}
              autoFocus
              className="file-rename"
              defaultValue={node.name}
              onBlur={(event) => commitRename(event.currentTarget.value)}
              onClick={(event) => event.stopPropagation()}
              onFocus={(event) => {
                const dot = event.currentTarget.value.lastIndexOf(".");
                event.currentTarget.setSelectionRange(0, dot > 0 ? dot : event.currentTarget.value.length);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") commitRename(event.currentTarget.value);
                if (event.key === "Escape") { setRenameError(null); setEditing(false); }
              }}
            />
          ) : (
            <b
              data-tooltip={node.kind === "file" ? t("Double-clic pour renommer") : undefined}
              onDoubleClick={(event) => {
                if (node.kind !== "file") return;
                event.stopPropagation();
                // Cancel the pending single-click selection.
                if (clickTimer.current !== null) { window.clearTimeout(clickTimer.current); clickTimer.current = null; }
                setEditing(true);
              }}
            >
              {node.name}
            </b>
          )}
          {renameError && <small className="file-rename-error">{renameError}</small>}
          {rowFlags.length > 0 && !renameError && (
            <span className="file-flags">
              {rowFlags.map((flag) => (
                <em className={`file-flag is-${flag}`} key={flag}>
                  {{ empty: t("Vide"), duplicate: t("En double"), "too-large": t("Trop volumineux"), system: t("Fichier système") }[flag]}
                </em>
              ))}
            </span>
          )}
          {/* The tree indentation already shows the folder: only folders get a subtitle (their file count). */}
          {node.kind === "directory" && (
            <small>{tn(leafPaths.length, "{count} fichier || {count} fichiers", { count: leafPaths.length })}</small>
          )}
        </div>
        <span className="file-size">
          {formatSize(node.sizeBytes)}
          <i aria-hidden="true" className="file-share" />
        </span>
        <div className="file-row-actions">
          {node.kind === "directory" && (
            <button
              aria-label={closed ? t("Ouvrir {name}", { name: node.name }) : t("Rabattre {name}", { name: node.name })}
              className={`folder-toggle ${closed ? "" : "open"}`}
              data-cursor="open"
              data-cursor-icon={closed ? "→" : "−"}
              data-cursor-label={closed ? t("Ouvrir") : t("Rabattre")}
              data-cursor-ring="free"
              onClick={() => props.onToggleFolder(node.path)}
              type="button"
            >
              <Icon name="chevron-right" />
            </button>
          )}
          <button
            aria-label={t("Retirer {name}", { name: node.name })}
            className="row-remove"
            data-cursor="delete"
            data-cursor-icon="trash"
            data-cursor-label={t("Retirer")}
            data-cursor-ring="free"
            onClick={() => props.onRemove(node.path)}
            type="button"
          >
            <TrashIcon />
          </button>
        </div>
      </div>
      {node.kind === "directory" && !closed && (
        <div className="tree-children">
          {node.children.map((child) => (
            <TreeBranch
              key={child.path}
              {...props}
              node={child}
              depth={props.depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TrashIcon() {
  return <Icon name="trash" />;
}

export function toggleSet(current: Set<string>, value: string): Set<string> {
  const next = new Set(current);
  next.has(value) ? next.delete(value) : next.add(value);
  return next;
}
export function toggleSelected(current: Set<string>, paths: string[]): Set<string> {
  const next = new Set(current);
  const all = paths.every((path) => next.has(path));
  paths.forEach((path) => (all ? next.delete(path) : next.add(path)));
  return next;
}
export function allDirectoryPaths(nodes: TreeNode[]): string[] {
  return nodes.flatMap((node) =>
    node.kind === "directory"
      ? [node.path, ...allDirectoryPaths(node.children)]
      : [],
  );
}
/** Scrolls to one setting and flashes it, so a value clicked in the bottom bar shows where it is changed. */
