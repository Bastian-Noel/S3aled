import { t } from "./i18n";
import { PageTabs, usePageTab } from "./design/page-tabs";
import { ServerValue } from "./design/server-value";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { BrandingSettingsV2 } from "@s3aled/contracts";
import { saveAdminSection, uploadBrandingAsset, type AdminSettings } from "./control-api";
import { ControlNotice, SaveBar } from "./control-shell";
import { FieldGroup, SectionTitle, SelectField, TextField } from "./control-fields";
import { friendlyApiError, resolveApiUrl } from "./upload-api";
import { appPalettes } from "./app-shell";

export function BrandingEditor(props: {
  settings: AdminSettings;
  onSettings(settings: AdminSettings): void;
  onToast(message: string): void;
}) {
  const source = props.settings.branding;
  const [draft, setDraft] = useState<BrandingSettingsV2>(() =>
    structuredClone(source),
  );
  const [saving, setSaving] = useState(false);

  const update = <K extends keyof BrandingSettingsV2>(
    key: K,
    value: BrandingSettingsV2[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      const settings = await saveAdminSection("branding", draft);
      props.onSettings(settings);
      setDraft(structuredClone(settings.branding));
      document.title = settings.branding.appName;
      const logo =
        settings.branding.logoMode === "URL"
          ? settings.branding.logoUrl
          : settings.branding.logoMode === "UPLOAD"
            ? resolveApiUrl("/v2/public/branding/assets/logo")
            : null;
      if (logo) localStorage.setItem("s3aled-logo-src", logo);
      else localStorage.removeItem("s3aled-logo-src");
      window.dispatchEvent(
        new CustomEvent("s3aled:branding", { detail: { logo } }),
      );
      const favicon =
        settings.branding.faviconMode === "URL"
          ? settings.branding.faviconUrl
          : settings.branding.faviconMode === "LOGO"
            ? logo
            : settings.branding.faviconMode === "UPLOAD"
              ? resolveApiUrl("/v2/public/branding/assets/favicon")
              : null;
      if (favicon) {
        let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
        if (!link) {
          link = document.createElement("link");
          link.rel = "icon";
          document.head.append(link);
        }
        link.href = favicon;
      } else document.querySelector("link[rel='icon']")?.remove();
      props.onToast(t("Identité de l’application enregistrée."));
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
    } finally {
      setSaving(false);
    }
  };

  const labels = {
    herbier: t("Herbier"),
    brume: t("Brume"),
    peche: t("Pêche"),
    lilas: t("Lilas"),
  } as const;
  const [tab, setTab] = usePageTab(["nom", "logo", "favicon"], "branding", (field) => /\.logo/u.test(field) ? "logo" : /\.favicon/u.test(field) ? "favicon" : "nom");

  return (
    <div className="control-section">
      <SectionTitle
        title={t("Identité")}
        description={t("Le nom met à jour le titre du navigateur et celui de l’application installée. Les images importées sont recadrées et converties localement avant leur envoi.")}
      />
      <PageTabs active={tab} label={t("Identité")} onChange={setTab} tabs={[{ id: "nom", label: t("Nom et thèmes") }, { id: "logo", label: t("Logo") }, { id: "favicon", label: t("Favicon") }]} />
      {tab === "nom" && <FieldGroup title={t("Nom et thème")}>
        <ServerValue path="branding.appName"><TextField
          label={t("Nom de l’application")}
          onChange={(event) => update("appName", event.target.value)}
          value={draft.appName}
        /></ServerValue>
        <div className="span-2"><ServerValue path="branding.defaultTheme"><div className="control-field" data-setting-key={"defaultTheme"}>
          <span>{t("Thème appliqué par défaut")}</span>
          <div className="admin-palette-grid">
            {appPalettes.map((palette) => (
              <button
                aria-pressed={draft.defaultTheme === palette}
                className={draft.defaultTheme === palette ? "selected" : ""}
                key={palette}
                onClick={() => update("defaultTheme", palette)}
                type="button"
              >
                <i className={`swatch ${palette}`} />
                <b>{labels[palette]}</b>
                <small>
                  {draft.defaultTheme === palette ? t("Par défaut") : t("Choisir")}
                </small>
              </button>
            ))}
          </div>
        </div></ServerValue></div>
      </FieldGroup>}
      {tab === "logo" && <FieldGroup
        title={t("Logo")}
        description={t("Import local, URL externe ou symbole S3aled par défaut.")}
      >
        <SelectField
          label={t("Source du logo")}
          onChange={(event) =>
            update(
              "logoMode",
              event.target.value as BrandingSettingsV2["logoMode"],
            )
          }
          value={draft.logoMode}
        >
          <option value="DEFAULT">{t("Logo par défaut")}</option>
          <option value="UPLOAD">{t("Image importée")}</option>
          <option value="URL">{t("URL externe")}</option>
        </SelectField>
        {draft.logoMode === "URL" && (
          <>
            <TextField
              label={t("URL du logo")}
              onChange={(event) => update("logoUrl", event.target.value || null)}
              type="url"
              value={draft.logoUrl ?? ""}
            />
            {draft.logoUrl && <BrandAssetPreview label={t("Aperçu du logo")} url={draft.logoUrl} />}
          </>
        )}
        {draft.logoMode === "UPLOAD" && (
          <BrandAssetPicker
            currentUrl={resolveApiUrl("/v2/public/branding/assets/logo")}
            kind="logo"
            onUploaded={() => update("logoMode", "UPLOAD")}
            onToast={props.onToast}
          />
        )}
      </FieldGroup>}
      {tab === "favicon" && <FieldGroup
        title={t("Favicon")}
        description={t("Le favicon peut reprendre le logo sans second fichier.")}
      >
        <SelectField
          label={t("Source du favicon")}
          onChange={(event) =>
            update(
              "faviconMode",
              event.target.value as BrandingSettingsV2["faviconMode"],
            )
          }
          value={draft.faviconMode}
        >
          <option value="LOGO">{t("Réutiliser le logo")}</option>
          <option value="UPLOAD">{t("Favicon importé")}</option>
          <option value="URL">{t("URL externe")}</option>
          <option value="DEFAULT">{t("Favicon par défaut")}</option>
        </SelectField>
        {draft.faviconMode === "URL" && (
          <>
            <TextField
              label={t("URL du favicon")}
              onChange={(event) =>
                update("faviconUrl", event.target.value || null)
              }
              type="url"
              value={draft.faviconUrl ?? ""}
            />
            {draft.faviconUrl && <BrandAssetPreview label={t("Aperçu du favicon")} url={draft.faviconUrl} />}
          </>
        )}
        {draft.faviconMode === "UPLOAD" && (
          <BrandAssetPicker
            currentUrl={resolveApiUrl("/v2/public/branding/assets/favicon")}
            kind="favicon"
            onUploaded={() => update("faviconMode", "UPLOAD")}
            onToast={props.onToast}
          />
        )}
      </FieldGroup>}
      <SaveBar
        dirty={JSON.stringify(draft) !== JSON.stringify(source)}
        onReset={() => setDraft(structuredClone(source))}
        onSave={() => void save()}
        saving={saving}
      />
    </div>
  );
}

export function BrandAssetPicker(props: {
  kind: "logo" | "favicon" | "pwa";
  currentUrl?: string | null;
  onUploaded(): void;
  onToast(message: string): void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (blob: Blob) => {
    setBusy(true);
    try {
      const data = await blobBase64(blob);
      const result = await uploadBrandingAsset(props.kind, blob.type, data);
      setUploadedUrl(resolveApiUrl(result.url));
      setFile(null);
      props.onUploaded();
      props.onToast(
        props.kind === "logo" ? t("Logo converti en WebP et enregistré.") : props.kind === "favicon" ? t("Favicon converti en WebP et enregistré.") : t("Icône PWA converti en WebP et enregistré."),
      );
    } catch (caught) {
      props.onToast(
        caught instanceof Error ? caught.message : friendlyApiError(caught),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="brand-asset-field span-2">
      <label
        className={`brand-drop ${file ? "compact" : ""}`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          setFile(event.dataTransfer.files[0] ?? null);
        }}
      >
        <input
          accept="image/*,.svg,.avif,.webp,.png,.jpg,.jpeg,.gif,.bmp"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          type="file"
        />
        <span>
          <b>{file ? t("Choisir une autre image") : t("Déposer ou sélectionner une image")}</b>
        </span>
        <small>
          {t("PNG, JPEG, WebP, AVIF, GIF, BMP ou SVG selon le navigateur · 1,5 Mo après conversion")}
        </small>
      </label>
      {!file && (uploadedUrl || props.currentUrl) && (
        <BrandAssetPreview
          label={
            props.kind === "logo"
              ? t("Aperçu du logo")
              : props.kind === "favicon"
                ? t("Aperçu du favicon")
                : t("Aperçu de l’icône PWA")
          }
          showError={Boolean(uploadedUrl)}
          url={uploadedUrl || props.currentUrl!}
        />
      )}
      {file && (
        <SquareImageCropper
          busy={busy}
          file={file}
          onSubmit={(blob) => void send(blob)}
          outputSize={props.kind === "favicon" ? 256 : 512}
        />
      )}
    </div>
  );
}

export function BrandAssetPreview(props: {
  label: string;
  url: string;
  showError?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [props.url]);
  if (failed && props.showError === false) return null;
  return (
    <div className="brand-asset-preview span-2">
      <span>{props.label}</span>
      {failed ? (
        <small>{t("L’image ne peut pas être chargée depuis cette adresse.")}</small>
      ) : (
        <img alt={props.label} onError={() => setFailed(true)} src={props.url} />
      )}
    </div>
  );
}

export function SquareImageCropper(props: {
  file: File;
  outputSize: number;
  busy: boolean;
  onSubmit(blob: Blob): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmap = useRef<BrandDrawable | null>(null);
  const drag = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    x: number;
    y: number;
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 50, y: 50 });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const objectUrl = URL.createObjectURL(props.file);
    setPreviewUrl(objectUrl);
    setReady(false);
    setError("");
    setZoom(1);
    setPosition({ x: 50, y: 50 });
    void decodeBrandImage(props.file)
      .then((image) => {
        if (!active) return closeBrandImage(image);
        closeBrandImage(bitmap.current);
        bitmap.current = image;
        setReady(true);
      })
      .catch(() => {
        if (active) setError(t("Ce format ne peut pas être décodé par ce navigateur."));
      });
    return () => {
      active = false;
      URL.revokeObjectURL(objectUrl);
      setPreviewUrl(null);
      closeBrandImage(bitmap.current);
      bitmap.current = null;
    };
  }, [props.file]);

  useEffect(() => {
    const element = canvas.current;
    const image = bitmap.current;
    if (!element || !image || !ready) return;
    const context = element.getContext("2d");
    if (!context) return;
    drawSquareCrop(context, image, element.width, zoom, position.x, position.y);
  }, [position.x, position.y, ready, zoom]);

  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setPosition({
      x: clamp(current.x - ((event.clientX - current.clientX) / bounds.width) * 100, 0, 100),
      y: clamp(current.y - ((event.clientY - current.clientY) / bounds.height) * 100, 0, 100),
    });
  };

  const submit = async () => {
    const blob = await normalizeBrandImage(
      props.file,
      props.outputSize,
      zoom,
      position.x,
      position.y,
    );
    props.onSubmit(blob);
  };

  return (
    <div className="square-cropper">
      <div
        className="square-cropper-stage"
        style={
          previewUrl
            ? {
                backgroundImage: `url(${JSON.stringify(previewUrl)})`,
                backgroundPosition: `${position.x}% ${position.y}%`,
                backgroundSize: `${zoom * 100}% ${zoom * 100}%`,
              }
            : undefined
        }
      >
        {previewUrl && (
          <img
            alt=""
            className="square-cropper-preview-image"
            src={previewUrl}
            style={{
              objectPosition: `${position.x}% ${position.y}%`,
              transform: `scale(${zoom})`,
              transformOrigin: `${position.x}% ${position.y}%`,
            }}
          />
        )}
        <canvas
          aria-label={t("Aperçu carré du recadrage")}
          height={640}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointerId: event.pointerId,
              clientX: event.clientX,
              clientY: event.clientY,
              x: position.x,
              y: position.y,
            };
          }}
          onPointerMove={move}
          onPointerUp={(event) => {
            event.currentTarget.releasePointerCapture(event.pointerId);
            drag.current = null;
          }}
          onWheel={(event) => {
            event.preventDefault();
            setZoom((current) => clamp(current + (event.deltaY < 0 ? 0.1 : -0.1), 1, 5));
          }}
          width={640}
        />
        <span>{t("APERÇU CARRÉ")}</span>
      </div>
      <div className="square-cropper-controls">
        {error && <ControlNotice tone="danger" title={t("Image illisible")}>{error}</ControlNotice>}
        <label>
          <span><b>{t("Zoom")}</b><output>{Math.round(zoom * 100)} %</output></span>
          <input max="5" min="1" onChange={(event) => setZoom(Number(event.target.value))} step=".05" type="range" value={zoom} />
        </label>
        <p>{t("Faites glisser l’image dans le carré ou utilisez la molette pour zoomer.")}</p>
        <div>
          <button onClick={() => { setZoom(1); setPosition({ x: 50, y: 50 }); }} type="button">{t("Recentrer")}</button>
          <button className="primary" disabled={!ready || props.busy} onClick={() => void submit()} type="button">
            {props.busy ? t("Conversion…") : t("Importer ce cadrage")}
          </button>
        </div>
      </div>
    </div>
  );
}

type BrandDrawable = ImageBitmap | HTMLImageElement;

function drawSquareCrop(
  context: CanvasRenderingContext2D,
  image: BrandDrawable,
  size: number,
  zoom: number,
  x: number,
  y: number,
) {
  const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  const crop = Math.min(width, height) / zoom;
  const maxX = Math.max(0, width - crop);
  const maxY = Math.max(0, height - crop);
  context.clearRect(0, 0, size, size);
  context.drawImage(image, (maxX * x) / 100, (maxY * y) / 100, crop, crop, 0, 0, size, size);
}

function closeBrandImage(image: BrandDrawable | null) {
  if (image && "close" in image) image.close();
}

async function decodeBrandImage(file: File): Promise<BrandDrawable> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fallback below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("IMAGE_DECODE_FAILED"));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

async function normalizeBrandImage(
  file: File,
  size: number,
  zoom: number,
  x: number,
  y: number,
): Promise<Blob> {
  const image = await decodeBrandImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error(
      t("Le navigateur ne permet pas la conversion de cette image."),
    );
  drawSquareCrop(context, image, size, zoom, x, y);
  closeBrandImage(image);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.9),
  );
  if (!blob) throw new Error(t("Conversion WebP impossible."));
  return blob;
}

function blobBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}
