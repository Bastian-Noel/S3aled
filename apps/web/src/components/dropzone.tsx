import { t, tn } from "../i18n";
import { useState } from "react";
/**
 * @fileoverview Drag & Drop Upload Zone Component.
 * 
 * Composant de zone de dépôt de fichiers et dossiers avec sélection de mode (fichiers/dossiers),
 * collage depuis le presse-papier et proposition automatique d'archivage ZIP.
 * 
 * @module @s3aled/web/components/dropzone
 */

import type { DragEvent } from "react";
import { Icon } from "./icon";

export interface DropzoneProps {
  picker: "files" | "folder";
  setPicker(value: "files" | "folder"): void;
  fileCount: number;
  zipDecision: "zip" | "separate" | "auto" | "ask" | null;
  /** Whether the ZIP option is currently on (the card is never offered when it already is). */
  zipActive: boolean;
  onZip(value: boolean): void;
  onResetZip(): void;
  onPick(): void;
  onDrop(event: DragEvent<HTMLElement>): void;
  onPaste(): void;
  pasteAllowed: boolean;
  /** MIME check available while dragging (before the drop); false = refused type. */
  acceptsType?(mime: string): boolean;
  fileAllowed: boolean;
  folderAllowed: boolean;
  dragAllowed: boolean;
  zipAllowed: boolean;
  invalid: boolean;
}

/**
 * Composant réutilisable pour le dépôt et la sélection des fichiers sources.
 */
export function Dropzone(props: DropzoneProps) {
  const [drag, setDrag] = useState<{ count: number; refused: number } | null>(null);
  const proposeZip =
    props.zipAllowed && props.fileCount > 1 && (props.zipDecision === null || props.zipDecision === "ask") && !props.zipActive;
  return (
    <section
      aria-label={t("Déposer des fichiers ou un dossier")}
      className={`dropzone reveal is-visible ${proposeZip ? "zip-proposal-visible" : ""} ${props.invalid ? "validation-error" : ""}`}
      data-cursor="upload"
      data-cursor-icon="↑"
      data-cursor-label={props.dragAllowed ? t("Déposer") : t("Choisir")}
      data-cursor-ring="free"
      id="dropzone"
      tabIndex={0}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("button")) props.onPick();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") props.onPick();
      }}
      onDragOver={(event) => {
        if (!props.dragAllowed) return;
        event.preventDefault();
        event.currentTarget.classList.add("dragover");
        // Count and type are readable during the drag; names and sizes only after the drop.
        const items = Array.from(event.dataTransfer.items).filter((item) => item.kind === "file");
        const refused = items.filter((item) => props.acceptsType && !props.acceptsType(item.type)).length;
        if (!drag || drag.count !== items.length || drag.refused !== refused) setDrag({ count: items.length, refused });
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        event.currentTarget.classList.remove("dragover");
        setDrag(null);
      }}
      onDrop={(event) => { setDrag(null); props.onDrop(event); }}
    >
      <div aria-hidden="true" className="drop-pigment" />
      {drag && drag.count > 0 && (
        <div aria-hidden="true" className={`drop-count ${drag.refused ? "is-refused" : ""}`}>
          <b>{drag.count}</b>
          <span>
            {drag.refused
              ? tn(drag.refused, "{refused} type refusé || {refused} types refusés", { refused: drag.refused })
              : tn(drag.count, "élément à déposer || éléments à déposer")}
          </span>
        </div>
      )}
      <div className="drop-normal">
        <span className="drop-icon"><Icon name="arrow-up" /></span>
        <h2>{props.dragAllowed ? t("Déposer ici") : t("Choisir une source")}</h2>
        <p>
          {props.dragAllowed
            ? t("Glissez des fichiers ou choisissez une source.")
            : t("Utilisez une des sources autorisées ci-dessous.")}
        </p>
        <div aria-label={t("Type d’ajout")} className="picker-switch" role="group">
          {props.fileAllowed && (
            <button
              className={props.picker === "files" ? "active" : ""}
              data-cursor="add"
              data-cursor-icon="+"
              data-cursor-label={t("Ajouter des fichiers")}
              data-cursor-ring="free"
              onClick={() => props.setPicker("files")}
              type="button"
            >
              {t("Fichiers")}
            </button>
          )}
          {props.folderAllowed && (
            <button
              className={props.picker === "folder" ? "active" : ""}
              data-cursor="add"
              data-cursor-icon="+"
              data-cursor-label={t("Ajouter un dossier")}
              data-cursor-ring="free"
              onClick={() => props.setPicker("folder")}
              type="button"
            >
              {t("Dossier")}
            </button>
          )}
        </div>
        {props.pasteAllowed && (
          <button
            aria-keyshortcuts="Control+V"
            className="clipboard-button"
            data-cursor="add"
            data-cursor-icon="+"
            data-cursor-label={t("Lire le presse-papiers")}
            onClick={props.onPaste}
            type="button"
          >
            {t("Coller depuis le presse-papiers")}
          </button>
        )}
        <div
          className={`drop-decision-status ${props.fileCount > 1 && props.zipDecision && props.zipDecision !== "ask" ? "" : "hidden"}`}
        >
          <span>
            {props.zipDecision === "auto"
              ? t("Archive ZIP activée automatiquement : beaucoup de petits fichiers")
              : props.zipDecision === "zip"
                ? t("Archive ZIP activée")
                : t("Fichiers conservés séparément")}
          </span>
          <button
            data-cursor="open"
            data-cursor-icon="↻"
            data-cursor-label={t("Modifier")}
            onClick={props.onResetZip}
            type="button"
          >
            {t("Modifier")}
          </button>
        </div>
      </div>
      <div aria-live="polite" className="drop-zip-proposal">
        <div className="zip-proposal-icon"><Icon name="file-zip" /></div>
        <div className="zip-proposal-copy">
          <h3>{t("Créer une archive ZIP ?")}</h3>
          <p>
            {t("Un seul fichier à télécharger, sans modifier votre dépôt actuel.")}
          </p>
        </div>
        <div className="zip-proposal-actions">
          <button
            className="zip-accept"
            data-cursor="add"
            data-cursor-icon="+"
            data-cursor-label={t("Créer le ZIP")}
            onClick={() => props.onZip(true)}
            type="button"
          >
            {t("Créer le ZIP")}
          </button>
          <button
            className="zip-refuse"
            data-cursor="remove"
            data-cursor-icon="−"
            data-cursor-label={t("Garder séparés")}
            onClick={() => props.onZip(false)}
            type="button"
          >
            {t("Garder séparés")}
          </button>
        </div>
      </div>
    </section>
  );
}
