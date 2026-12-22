import { intlLocale, rich, t, tn } from "./i18n";
import { GooeyBrandMark } from "./design/gooey";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { shareTokenFromPath } from "./router";
import {
  archiveMemoryRisk,
  chooseDownloadStrategy,
  createFileSystemDownloadSink,
  V2DownloadClient,
  type DownloadEnvironment,
  type DownloadSink,
  type DownloadProgress,
  type PublicTransferFile,
  type PublicTransferPreview,
} from "@s3aled/download-client";
import { createZipArchive, normalizeRelativePath } from "@s3aled/upload-client";
import { CursorTarget } from "./app-shell";
import { TextField } from "./control-fields";
import { createServiceWorkerDownloadSink, detectDownloadEnvironment } from "./download-stream";
import { SpeedHistory } from "@s3aled/client-core";
import { friendlyApiError, loadPublicConfig, measured, transport } from "./upload-api";
import type { UploadProgress } from "./upload-api";
import { TransferProgressView } from "./upload-flow";
import { setFaviconProgress } from "./design/animated-favicon";
import { beginBrandBusy } from "./design/brand-motion";
import { formatSize } from "./upload-model";
import { fileIconName, GlyphIcon, Icon } from "./components/icon";
import { PublicFooter } from "./public-info";

const downloadClient = new V2DownloadClient({ transport });

type DownloadUiProgress = Omit<DownloadProgress, "stage"> & {
  stage: DownloadProgress["stage"] | "archiving";
  fileIndex: number;
  fileCount: number;
};

interface DownloadCompletion {
  fileCount: number;
  totalBytes: number;
  encrypted: boolean;
  archived: boolean;
  /** Handed to the browser's download manager: the page cannot see it finish nor verify it. */
  native?: boolean;
  /** Same counted session: reopening it costs no extra download (useful if the browser prompt was dismissed). */
  nativeRetry?: { url: string; expiresAt?: string };
}

const MEMORY_RISK_MESSAGE = t("Fichier volumineux pour cet appareil : il sera assemblé en mémoire avant l’enregistrement et peut échouer. En cas d’échec, ouvrez le lien sur un ordinateur avec Chrome, Edge ou Firefox.");

export function DownloadPage() {
  const token = useMemo(() => shareTokenFromPath(window.location.pathname) ?? "", []);
  const [fragmentKey, setFragmentKey] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("key") ?? undefined);
  const [appName, setAppName] = useState("S3aled");
  const [transfer, setTransfer] = useState<PublicTransferPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [activeAll, setActiveAll] = useState(false);
  const [progress, setProgress] = useState<DownloadUiProgress | null>(null);
  const [completion, setCompletion] = useState<DownloadCompletion | null>(null);
  const [terminalMessage, setTerminalMessage] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState<{ offline: boolean } | null>(null);
  const onRetry = (info: { offline: boolean }) => setReconnecting({ offline: info.offline });
  const abortRef = useRef<AbortController | null>(null);
  const environment = useMemo(() => detectDownloadEnvironment(), []);

  useEffect(() => {
    const controller = new AbortController();
    if (!token) {
      setError(t("Ce lien de téléchargement est incomplet."));
      return () => controller.abort();
    }
    void Promise.all([
      loadPublicConfig().then((config) => setAppName(config.branding.appName)),
      previewWithRetry(token, controller.signal).then(setTransfer),
    ]).catch((caught) => setError(downloadError(caught)));
    return () => controller.abort();
  }, [token]);

  const createProgressHandler = (files: PublicTransferFile[], maximumPercent: number) => {
    const processedByFile = new Map<string, number>();
    const receivedByFile = new Map<string, number>();
    const totalBytes = files.reduce((sum, file) => sum + file.sourceSizeBytes, 0);
    const history = new SpeedHistory();
    return (snapshot: DownloadProgress) => {
      if (snapshot.stage === "network") {
        receivedByFile.set(snapshot.fileId, Math.max(receivedByFile.get(snapshot.fileId) ?? 0, snapshot.transferredBytes));
        history.record(snapshot.fileId, receivedByFile.get(snapshot.fileId)!);
      }
      if (snapshot.stage === "processing" || snapshot.phase === "completed") {
        processedByFile.set(snapshot.fileId, Math.max(processedByFile.get(snapshot.fileId) ?? 0, snapshot.progressPercent));
      }
      const processedBytes = files.reduce((sum, file) => sum + file.sourceSizeBytes * (processedByFile.get(file.id) ?? 0) / 100, 0);
      const rawPercent = totalBytes > 0 ? processedBytes / totalBytes * 100 : 100;
      const overallPercent = rawPercent * maximumPercent / 100;
      setReconnecting(null);
      setProgress({
        ...snapshot,
        ...measured(history, { phase: "transferring", totalBytes, transferredBytes: processedBytes, estimatedRemainingSeconds: null }),
        progressPercent: overallPercent,
        transferredBytes: processedBytes,
        totalBytes,
        fileIndex: Math.max(1, files.findIndex((entry) => entry.id === snapshot.fileId) + 1),
        fileCount: files.length,
      });
    };
  };

  const download = async (file: PublicTransferFile) => {
    if (activeFileId || activeAll) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setActiveFileId(file.id);
    setProgress(null);
    setCompletion(null);
    setError(null);
    try {
      const { strategy } = chooseDownloadStrategy({ sizeBytes: file.storedSizeBytes, encrypted: file.encrypted }, environment);
      if (strategy === "native") {
        // The browser's download manager streams to disk and resumes on its own; the signed URL forces an attachment.
        const { url, expiresAt } = await downloadClient.startNativeDownload(token, file, controller.signal);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.rel = "noopener";
        anchor.hidden = true;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTransfer((current) => current ? { ...current, downloadCount: Math.min(current.maxDownloads ?? Number.MAX_SAFE_INTEGER, current.downloadCount + 1) } : current);
        setCompletion({ fileCount: 1, totalBytes: file.sourceSizeBytes, encrypted: false, archived: false, native: true, nativeRetry: { url, ...(expiresAt ? { expiresAt } : {}) } });
        return;
      }
      let sink: DownloadSink | undefined;
      if (strategy === "file-picker") {
        const picker = (window as unknown as {
          showSaveFilePicker(options: { suggestedName: string }): Promise<Parameters<typeof createFileSystemDownloadSink>[0]>;
        }).showSaveFilePicker;
        sink = await createFileSystemDownloadSink(await picker({ suggestedName: file.name }));
      } else if (strategy === "service-worker") {
        // Opened before the counted session: if the worker is unavailable, fall back to memory without a second count.
        sink = await createServiceWorkerDownloadSink({
          fileName: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.crypto?.originalSizeBytes ?? file.sourceSizeBytes,
        }).catch(() => undefined);
      }
      const onProgress = createProgressHandler([file], 100);
      const result = await downloadClient.downloadFile(token, file, {
        ...(fragmentKey ? { shareFragmentSecret: fragmentKey } : {}),
        ...(sink ? { sink } : {}),
        signal: controller.signal,
        onProgress,
        onRetry,
      });
      if (result.blob) {
        const objectUrl = URL.createObjectURL(result.blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = file.name;
        anchor.hidden = true;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      }
      setTransfer((current) => current ? { ...current, downloadCount: Math.min(current.maxDownloads ?? Number.MAX_SAFE_INTEGER, current.downloadCount + 1) } : current);
      setCompletion({ fileCount: 1, totalBytes: file.sourceSizeBytes, encrypted: file.encrypted, archived: false });
    } catch (caught) {
      if ((caught as Error).name !== "AbortError") {
        const failure = downloadFailure(caught);
        if (failure.terminal) setTerminalMessage(failure.message);
        else setError(failure.message);
      }
      setProgress(null);
    } finally {
      abortRef.current = null; setReconnecting(null);
      setActiveFileId(null);
    }
  };

  const downloadAll = async () => {
    if (!transfer || activeFileId || activeAll) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setActiveAll(true); setError(null); setProgress(null); setCompletion(null);
    try {
      if (transfer.encrypted && !fragmentKey) throw new Error("DOWNLOAD_DECRYPTION_KEY_REQUIRED");
      const onProgress = createProgressHandler(transfer.files, 88);
      const downloaded = await downloadClient.downloadFiles(token, transfer.files, {
        ...(fragmentKey ? { shareFragmentSecret: fragmentKey } : {}),
        signal: controller.signal,
        onProgress,
        onRetry,
      });
      const totalBytes = transfer.files.reduce((sum, file) => sum + file.sourceSizeBytes, 0);
      const archive = await createZipArchive(downloaded.map((item) => ({
        file: new File([item.blob!], item.file.name, { type: item.file.mimeType }),
        relativePath: normalizeRelativePath(item.file.relativePath || item.file.name),
      })), {
        level: 0,
        signal: controller.signal,
        onProgress: (done, total) => setProgress((current) => ({
          ...(current ?? emptyDownloadProgress(transfer.files.length, totalBytes)),
          phase: "compressing",
          stage: "archiving",
          progressPercent: 88 + (total > 0 ? done / total : 1) * 12,
          transferredBytes: totalBytes,
          totalBytes,
          fileIndex: transfer.files.length,
          fileCount: transfer.files.length,
        })),
      });
      const objectUrl = URL.createObjectURL(archive);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${safeArchiveName(transfer.label || appName)}.zip`;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      setTransfer((current) => current ? { ...current, downloadCount: Math.min(current.maxDownloads ?? Number.MAX_SAFE_INTEGER, current.downloadCount + 1) } : current);
      setCompletion({ fileCount: transfer.files.length, totalBytes, encrypted: transfer.encrypted, archived: true });
    } catch (caught) {
      const failure = downloadFailure(caught);
      if (failure.terminal) setTerminalMessage(failure.message);
      else setError(failure.message);
      setProgress(null);
    }
    finally { abortRef.current = null; setReconnecting(null); setActiveAll(false); }
  };

  return <div className="public-download-page">
    <header className="public-download-header">
      <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Accueil") }}>
        <a className="brand" href="/"><GooeyBrandMark /><span>{appName}</span></a>
      </CursorTarget>
      <span>{t("Réception sécurisée")}</span>
    </header>
    <main className="download-shell">
      {error && !transfer ? <DownloadFailure message={error} /> : !transfer ? <section className="download-loading" role="status"><span className="download-spinner" /><p>{t("Ouverture du partage…")}</p></section> : (() => {
        const limitReached = transfer.maxDownloads !== null && transfer.downloadCount >= transfer.maxDownloads;
        const closedMessage = terminalMessage ?? (limitReached ? t("La limite de téléchargements de ce lien est atteinte. Il n’est désormais plus valide.") : null);
        return <>
        <section className="download-intro">
          <span className="eyebrow mono">{t("S3ALED / TÉLÉCHARGER")}</span>
          <h1>{transfer.label || t("Vos fichiers sont prêts.")}</h1>
          {transfer.message && <p>{transfer.message}</p>}
          <div className="download-meta">
            <span><small>{t("FICHIERS")}</small><b>{transfer.files.length}</b></span>
            <span><small>{t("VOLUME")}</small><b>{formatSize(transfer.files.reduce((sum, file) => sum + file.sourceSizeBytes, 0))}</b></span>
            <span><small>{t("EXPIRATION")}</small><b>{new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium" }).format(new Date(transfer.expiresAt))}</b></span>
            <span><small>{t("TÉLÉCHARGEMENTS")}</small><b>{transfer.downloadCount} / {transfer.maxDownloads ?? <Icon name="infinity" label={t("illimité")} />}</b></span>
          </div>
        </section>
        {transfer.encrypted && !fragmentKey && <KeyEntry onKey={setFragmentKey} />}
        {error && <div className="download-warning" role="alert">{error}</div>}
        {!closedMessage && !completion && !activeAll && !activeFileId && <DownloadSecuritySummary files={transfer.files} />}
        {completion ? <DownloadCompletionState completion={completion} linkClosed={limitReached} />
          : closedMessage ? <DownloadClosedState message={closedMessage} />
            : activeAll || activeFileId ? <DownloadProgressState direct={Boolean(transfer.direct)} reconnecting={reconnecting} encrypted={activeAll ? transfer.encrypted : Boolean(transfer.files.find((file) => file.id === activeFileId)?.encrypted)} onAbort={() => abortRef.current?.abort()} progress={progress} />
              : transfer.files.length === 1 ? <SingleFileDownload environment={environment} file={transfer.files[0]!} keyAvailable={!transfer.encrypted || Boolean(fragmentKey)} onDownload={() => void download(transfer.files[0]!)} />
                : <><div className="download-choice"><span><b>{t("Contenu du partage")}</b><small>{t("Téléchargez l’ensemble ou choisissez un fichier dans l’arborescence.")}</small></span><CursorTarget interaction={{ intent: "success", icon: "↓", label: t("Tout télécharger") }}><button disabled={transfer.encrypted && !fragmentKey} onClick={() => void downloadAll()} type="button">{t("Tout télécharger · {count} fichiers", { count: transfer.files.length })}</button></CursorTarget></div>{archiveMemoryRisk(transfer.files.reduce((sum, file) => sum + file.sourceSizeBytes, 0), environment) && <div className="download-warning" role="note">{t("L’archive ZIP est assemblée en mémoire : pour un partage aussi volumineux, préférez télécharger les fichiers un par un.")}</div>}{transfer.files.some((file) => chooseDownloadStrategy({ sizeBytes: file.storedSizeBytes, encrypted: file.encrypted }, environment).memoryRisk) && <div className="download-warning" role="note">{MEMORY_RISK_MESSAGE}</div>}<DownloadTree activeFileId={null} disabled={false} files={transfer.files} {...(fragmentKey ? { fragmentKey } : {})} hideActions={false} onAbort={() => { abortRef.current?.abort(); }} onDownload={(file) => void download(file)} progress={null} /></>}
        {transfer.direct && <p className="download-security-note">{t("Les données arrivent directement depuis le stockage S3/R2. L’API ne transporte jamais le contenu des fichiers.")}</p>}
      </>; })()}
    </main>
    <PublicFooter reportPath={window.location.pathname} />
  </div>;
}

function DownloadSecuritySummary({ files }: { files: PublicTransferFile[] }) {
  const encryptedCount = files.filter((file) => file.encrypted).length;
  const integrityModes = [...new Set(files.flatMap((file) => [file.integrity?.sha256 ? "SHA-256" : "", file.integrity?.crc32c ? "CRC32C" : ""]).filter(Boolean))];
  const integrityCount = files.filter((file) => Boolean(file.integrity?.sha256 || file.integrity?.crc32c)).length;
  const encryptedLabel = encryptedCount === 0 ? t("Désactivé") : encryptedCount === files.length ? t("AES-256-GCM actif") : t("{encryptedCount}/{count} fichiers chiffrés", { encryptedCount, count: files.length });
  const integrityLabel = integrityCount === 0 ? t("Non fourni") : integrityCount === files.length ? t("{integrityModes} actif", { integrityModes: integrityModes.join(" + ") }) : t("{integrityCount}/{count} fichiers contrôlés", { integrityCount, count: files.length });
  return <section className="download-security-summary" aria-label={t("Sécurité appliquée avant le téléchargement")}><span className={encryptedCount ? "active" : "inactive"}><i aria-hidden="true"><Icon name={encryptedCount ? "lock" : "lock-open"} /></i><span><small>{t("CHIFFREMENT")}</small><b>{encryptedLabel}</b><em>{encryptedCount ? t("Déchiffrement local avant l’enregistrement") : t("Aucun déchiffrement nécessaire")}</em></span></span><span className={integrityCount ? "active" : "inactive"}><i aria-hidden="true"><Icon name={integrityCount ? "shield-check" : "warning"} /></i><span><small>{t("INTÉGRITÉ")}</small><b>{integrityLabel}</b><em>{integrityCount ? t("Vérification incluse dans la progression") : t("Aucune empreinte disponible")}</em></span></span></section>;
}

function SingleFileDownload(props: { file: PublicTransferFile; environment: DownloadEnvironment; keyAvailable: boolean; onDownload(): void }) {
  const choice = chooseDownloadStrategy({ sizeBytes: props.file.storedSizeBytes, encrypted: props.file.encrypted }, props.environment);
  return <>
    <section className="download-single-card">
      <span className="download-single-icon" aria-hidden="true"><Icon name={fileIconName(props.file.name)} /></span>
      <div className="download-single-copy"><small>{t("FICHIER À TÉLÉCHARGER")}</small><h2>{props.file.name}</h2><p>{formatSize(props.file.sourceSizeBytes)}{props.file.encrypted ? t(" · Chiffré AES-256-GCM") : ""}</p>{choice.strategy === "native"
        ? <span><i><Icon name="arrow-down" /></i>{" "}{t("Téléchargement géré par votre navigateur (reprise native, sans contrôle d’intégrité)")}</span>
        : <span><i><Icon name="check" /></i>{" "}{t("Contrôle d’intégrité dans votre navigateur")}</span>}</div>
      <CursorTarget interaction={{ intent: "success", icon: "↓", label: t("Télécharger") }}><button disabled={!props.keyAvailable} onClick={props.onDownload} type="button"><span>{t("Télécharger le fichier")}</span><i aria-hidden="true"><Icon name="arrow-down" /></i></button></CursorTarget>
    </section>
    {choice.memoryRisk && <div className="download-warning" role="note">{MEMORY_RISK_MESSAGE}</div>}
  </>;
}

function DownloadProgressState(props: { direct: boolean; progress: DownloadUiProgress | null; encrypted: boolean; reconnecting: { offline: boolean } | null; onAbort(): void }) {
  const progress = props.progress;
  useEffect(() => { setFaviconProgress(progress?.progressPercent ?? 0); }, [progress?.progressPercent]);
  useEffect(() => () => setFaviconProgress(null), []);
  useEffect(() => beginBrandBusy(), []);
  const phaseKey = progress?.stage === "archiving" ? "archiving" : progress?.stage === "processing" ? "processing" : progress ? "receiving" : "preparing";
  const phrases = {
    preparing: [t("Préparation du téléchargement…"), t("Connexion au stockage…")],
    receiving: [t("Réception des fichiers…"), ...(props.direct ? [t("Les données arrivent directement du stockage…")] : []), t("Téléchargement en cours, tout se passe bien…"), t("Encore un peu de patience…")],
    processing: props.encrypted
      ? [t("Déchiffrement dans votre navigateur…"), t("Vérification de l’intégrité…"), t("La clé n’a jamais quitté ce lien…")]
      : [t("Vérification de l’intégrité…"), t("Contrôle de chaque fichier reçu…")],
    archiving: [t("Création du ZIP sur votre appareil…"), t("Assemblage des fichiers…")],
  }[phaseKey]!;
  return <TransferProgressView
    cancelLabel={t("Annuler le téléchargement")}
    detailsAvailable
    detailsOpenByDefault={false}
    direction="down"
    facts={[
      { label: t("Écoulé"), value: formatDownloadElapsed(progress?.elapsedSeconds) },
      ...(props.direct ? [{ label: t("Trajet"), value: "S3 / R2 → navigateur" }] : []),
    ]}
    fileName={progress?.stage === "archiving" ? t("Assemblage sans compression") : progress?.fileName ?? null}
    filePosition={progress ? t("Fichier {fileIndex} sur {fileCount}", { fileIndex: progress.fileIndex, fileCount: progress.fileCount }) : t("Préparation sécurisée")}
    metrics={[
      { label: t("Reçu"), value: `${formatSize(progress?.transferredBytes ?? 0)}${progress?.totalBytes ? ` / ${formatSize(progress.totalBytes)}` : ""}` },
      { label: t("Débit"), value: formatDownloadRate(progress?.instantaneousBytesPerSecond ?? progress?.averageBytesPerSecond) },
      { label: t("Restant"), value: formatDownloadRemaining(progress?.estimatedRemainingSeconds) },
    ]}
    onCancel={props.onAbort}
    percent={progress?.progressPercent ?? 0}
    phaseKey={phaseKey}
    phrases={phrases}
    progress={progress}
    reconnecting={props.reconnecting}
    speed={progress?.instantaneousBytesPerSecond ?? progress?.averageBytesPerSecond ?? 0}
  />;
}

function DownloadCompletionState({ completion, linkClosed }: { completion: DownloadCompletion; linkClosed: boolean }) {
  const retry = completion.nativeRetry;
  if (completion.native) return <section className="download-completion" role="status">
    <div className="download-completion-mark" aria-hidden="true"><Icon name="arrow-down" /></div>
    <div className="download-completion-heading"><small>{t("TÉLÉCHARGEMENT LANCÉ")}</small><h2>{t("Votre navigateur enregistre le fichier.")}</h2><p>{t("{totalBytes} · suivez la progression dans les téléchargements du navigateur, qui reprend seul en cas de coupure.", { totalBytes: formatSize(completion.totalBytes) })}</p></div>
    <div className="download-completion-facts">
      <span style={{ "--fact-delay": "80ms" } as CSSProperties}><i><Icon name="arrow-down" /></i><small>{t("ENREGISTREMENT")}</small><b>{t("Direct sur le disque")}</b></span>
      <span style={{ "--fact-delay": "160ms" } as CSSProperties}><i>–</i><small>{t("INTÉGRITÉ")}</small><b>{t("Non vérifiée dans le navigateur")}</b></span>
    </div>
    {retry && <p className="download-completion-limit">{retry.expiresAt ? rich(t("Rien ne s’est lancé ou le téléchargement a échoué ? <0>Relancer le téléchargement</0> (possible jusqu’à {value}, sans compter un nouveau téléchargement).", { value: new Intl.DateTimeFormat(intlLocale(), { timeStyle: "short" }).format(new Date(retry.expiresAt)) }), [(text) => <a href={retry.url} rel="noopener">{text}</a>]) : rich(t("Rien ne s’est lancé ou le téléchargement a échoué ? <0>Relancer le téléchargement</0> (sans compter un nouveau téléchargement)."), [(text) => <a href={retry.url} rel="noopener">{text}</a>])}</p>}
    {linkClosed && <p className="download-completion-limit">{t("C’était la dernière utilisation autorisée : le lien n’accepte plus de nouveau téléchargement.")}</p>}
  </section>;
  return <section className="download-completion" role="status">
    <div className="download-completion-mark" aria-hidden="true"><Icon name="check" /></div>
    <div className="download-completion-heading"><small>{t("TÉLÉCHARGEMENT TERMINÉ")}</small><h2>{completion.archived ? t("Votre archive est prête.") : t("Votre fichier est enregistré.")}</h2><p>{tn(completion.fileCount, "{fileCount} fichier · {totalBytes} · traitement réalisé localement || {fileCount} fichiers · {totalBytes} · traitement réalisé localement", { fileCount: completion.fileCount, totalBytes: formatSize(completion.totalBytes) })}</p></div>
    <div className="download-completion-facts">
      <span style={{ "--fact-delay": "80ms" } as CSSProperties}><i><Icon name="check" /></i><small>{t("INTÉGRITÉ")}</small><b>{t("Vérifiée")}</b></span>
      <span style={{ "--fact-delay": "160ms" } as CSSProperties}><i><Icon name="check" /></i><small>{t("CHIFFREMENT")}</small><b>{completion.encrypted ? t("Déchiffrement terminé") : t("Flux sécurisé")}</b></span>
      <span style={{ "--fact-delay": "240ms" } as CSSProperties}><i><Icon name="check" /></i><small>{completion.archived ? t("ARCHIVE") : t("ENREGISTREMENT")}</small><b>{completion.archived ? t("ZIP local sans compression") : t("Fichier local terminé")}</b></span>
    </div>
    {linkClosed && <p className="download-completion-limit">{t("Ce téléchargement était la dernière utilisation autorisée : le lien est maintenant fermé.")}</p>}
  </section>;
}

interface DownloadTreeNode { name: string; path: string; file?: PublicTransferFile; children: DownloadTreeNode[] }
function DownloadTree(props: { files: PublicTransferFile[]; activeFileId: string | null; disabled: boolean; hideActions: boolean; fragmentKey?: string; progress: DownloadUiProgress | null; onDownload(file: PublicTransferFile): void; onAbort(): void }) {
  const tree = useMemo(() => buildDownloadTree(props.files), [props.files]);
  return <section className="download-file-list download-tree" aria-label={t("Arborescence des fichiers")}>{tree.map((node) => <DownloadTreeRow {...props} depth={0} key={node.path} node={node} />)}</section>;
}
function DownloadTreeRow(props: { node: DownloadTreeNode; depth: number; activeFileId: string | null; disabled: boolean; hideActions: boolean; fragmentKey?: string; progress: DownloadUiProgress | null; onDownload(file: PublicTransferFile): void; onAbort(): void }) {
  const { node } = props;
  if (!node.file) return <div className="download-tree-group"><div className="download-folder" style={{ "--download-depth": props.depth } as CSSProperties}><span aria-hidden="true"><Icon name="folder" /></span><b>{node.name}</b><small>{t("{count} élément(s)", { count: node.children.length })}</small></div>{node.children.map((child) => <DownloadTreeRow {...props} depth={props.depth + 1} key={child.path} node={child} />)}</div>;
  const file = node.file; const active = props.activeFileId === file.id; const percent = active && props.progress ? Math.round(props.progress.progressPercent) : 0;
  return <article className={active ? "active" : ""} style={{ "--download-depth": props.depth } as CSSProperties}>
    <span className="download-file-icon" aria-hidden="true"><Icon name={fileIconName(file.name)} /></span>
    <span className="download-file-copy"><b>{file.name}</b><small>{formatSize(file.sourceSizeBytes)}{file.encrypted ? t(" · chiffré localement") : ""}</small>{active && <><em>{props.progress?.stage === "processing" ? (file.encrypted ? t("Déchiffrement et vérification") : t("Vérification")) : t("Téléchargement direct")}</em><span className="download-progress"><i style={{ width: `${percent}%` }} /></span></>}</span>
    {!props.hideActions && <CursorTarget interaction={{ intent: active ? "open" : "success", icon: active ? t("×") : "↓", label: active ? t("Annuler") : t("Télécharger ce fichier") }}><button disabled={props.disabled || Boolean(props.activeFileId && !active) || (file.encrypted && !props.fragmentKey)} onClick={() => active ? props.onAbort() : props.onDownload(file)} type="button">{active ? `${percent}%` : t("Télécharger")}<span aria-hidden="true"><GlyphIcon glyph={active ? t("×") : "↓"} /></span></button></CursorTarget>}
  </article>;
}
function buildDownloadTree(files: PublicTransferFile[]) {
  const roots: DownloadTreeNode[] = [];
  for (const file of files) { const parts = (file.relativePath || file.name).replaceAll("\\", "/").split("/").filter(Boolean); let level = roots; let path = ""; parts.forEach((name, index) => { path = path ? `${path}/${name}` : name; let node = level.find((entry) => entry.name === name); if (!node) { node = { name, path, ...(index === parts.length - 1 ? { file } : {}), children: [] }; level.push(node); } level = node.children; }); }
  const sort = (nodes: DownloadTreeNode[]) => nodes.sort((a, b) => Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name, intlLocale())).forEach((node) => sort(node.children)); sort(roots); return roots;
}

/** A link received by e-mail has no key: it travels separately, and stays in this page (never sent to the server). */
function KeyEntry(props: { onKey(key: string): void }) {
  const [text, setText] = useState("");
  // The whole link works too, for who pastes everything they received.
  const key = text.includes("#") ? new URLSearchParams(text.slice(text.indexOf("#") + 1)).get("key") ?? "" : text.trim();
  return <form className="download-key" onSubmit={(event) => { event.preventDefault(); if (key) props.onKey(key); }}>
    <p>{rich(t("<0>Ces fichiers sont chiffrés.</0> Collez la clé que l’expéditeur vous a transmise. Elle reste dans votre navigateur."), [(text) => <b>{text}</b>])}</p>
    <TextField autoComplete="off" label={t("Clé de déchiffrement")} onChange={(event) => setText(event.target.value)} value={text} />
    <button className="ds-button primary" disabled={!key} type="submit">{t("Déverrouiller")}</button>
  </form>;
}

function DownloadFailure({ message }: { message: string }) {
  const closed = /(révoqué|expiré|bloqué|limite de téléchargements)/iu.test(message);
  return <section className={`download-failure ${closed ? "closed" : ""}`}><span aria-hidden="true"><GlyphIcon glyph={closed ? t("×") : "!"} /></span>{closed && <small>{t("LIEN FERMÉ")}</small>}<h1>{closed ? t("Ce lien n’est plus valide.") : t("Lien indisponible.")}</h1><p>{message}</p><a href="/">{t("Retour à l’accueil")}</a></section>;
}

function DownloadClosedState({ message }: { message: string }) {
  return <section className="download-closed" role="status"><span aria-hidden="true"><Icon name="close" /></span><div><small>{t("LIEN FERMÉ")}</small><h2>{t("Ce lien n’est plus valide.")}</h2><p>{message}</p></div></section>;
}

function safeArchiveName(value: string) {
  return value.normalize("NFKC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim().slice(0, 120) || t("partage");
}

function emptyDownloadProgress(fileCount: number, totalBytes: number): DownloadUiProgress {
  return { phase: "compressing", stage: "archiving", progressPercent: 88, transferredBytes: totalBytes, totalBytes, instantaneousBytesPerSecond: 0, averageBytesPerSecond: 0, maximumBytesPerSecond: 0, estimatedRemainingSeconds: null, elapsedSeconds: 0, samples: [], fileId: "archive", fileName: t("Archive ZIP"), fileIndex: fileCount, fileCount };
}

function formatDownloadRate(value?: number) { return value && value > 0 ? `${formatSize(value)}/s` : t("Calcul…"); }
function formatDownloadRemaining(value?: number | null) { if (value === null || value === undefined || !Number.isFinite(value)) return t("Calcul…"); if (value <= 1) return t("Quelques secondes"); return value < 60 ? `${Math.ceil(value)} s` : t("{value} min", { value: Math.ceil(value / 60) }); }
function formatDownloadElapsed(value?: number) { if (!value || value < 1) return "—"; return value < 60 ? `${Math.floor(value)} s` : t("{value} min {value2} s", { value: Math.floor(value / 60), value2: Math.floor(value % 60) }); }

async function previewWithRetry(token: string, signal: AbortSignal) {
  let lastError: unknown;
  for (const delay of [0, 350, 900]) {
    if (delay) await new Promise<void>((resolve, reject) => { const timer = window.setTimeout(resolve, delay); signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true }); });
    try { return await downloadClient.preview(token, signal); } catch (error) { if ((error as Error).name === "AbortError") throw error; lastError = error; }
  }
  throw lastError;
}

function downloadFailure(error: unknown) {
  const message = friendlyApiError(error);
  const known: Record<string, string> = {
    TRANSFER_NOT_FOUND: t("Ce lien n’existe pas."),
    LINK_BLOCKED: t("Ce lien a été bloqué par l’administration après un signalement."),
    TRANSFER_REVOKED: t("Le propriétaire a révoqué ce lien."),
    TRANSFER_EXPIRED: t("Ce lien a expiré."),
    DOWNLOAD_LIMIT_REACHED: t("La limite de téléchargements de ce lien est atteinte."),
    FILE_UNAVAILABLE: t("Ce fichier n’est plus disponible."),
    DOWNLOAD_DECRYPTION_KEY_REQUIRED: t("La clé privée nécessaire au déchiffrement manque dans le lien."),
    DOWNLOAD_INTEGRITY_FAILED: t("Le contrôle d’intégrité a échoué. Le fichier n’a pas été enregistré."),
    DOWNLOAD_FINALIZATION_FAILED: t("Le fichier est enregistré, mais la confirmation auprès du serveur devra être resynchronisée."),
  };
  const apiCode = typeof error === "object" && error && "code" in error && typeof error.code === "string" ? error.code : "";
  const code = apiCode || (error instanceof Error ? error.message : "");
  const networkMessage = /failed to fetch|networkerror|load failed/iu.test(message) ? t("La connexion au service a été interrompue. Réessayez dans quelques instants.") : message;
  return { message: known[code] ?? networkMessage, terminal: ["LINK_BLOCKED", "TRANSFER_REVOKED", "TRANSFER_EXPIRED", "DOWNLOAD_LIMIT_REACHED", "FILE_UNAVAILABLE"].includes(code) };
}

function downloadError(error: unknown) { return downloadFailure(error).message; }
