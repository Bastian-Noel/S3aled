import { rich, t, tn } from "./i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { TransferResult, UploadProgress } from "./upload-api";
import { formatSize } from "./upload-model";
import { GlyphIcon, Icon } from "./components/icon";
import { SpeedChart } from "./design/speed-chart";
import { TransferScene } from "./design/transfer-journey";
import { ShareMailPanel, type ShareMailState } from "./share-mail";

export function UploadProgressPage(props: {
  progress: UploadProgress | null;
  fileCount: number;
  showTechnicalProgress: boolean;
  detailsOpenByDefault: boolean;
  directStorage: boolean;
  /** Set while a transient network failure is being retried; cleared by the next progress update. */
  reconnecting?: { offline: boolean } | null;
  onCancel(): void;
}) {
  const progress = props.progress;
  const phase = progress?.phase ?? "preparing";
  const speed = progress?.instantaneousBytesPerSecond ?? progress?.averageBytesPerSecond ?? 0;
  const fileIndex = progress?.fileIndex ?? 0;
  return <main className="page transfer-flow-page">
    <section className="transfer-stage" aria-live="polite">
      <header className="transfer-stage-heading">
        <h1>{rich(t("Envoi <0>en cours</0>"), [(text) => <em>{text}</em>])}</h1>
        {props.directStorage && <p>{t("Les fichiers partent directement vers le stockage, sans passer par le serveur de l’application.")}</p>}
      </header>
      <TransferProgressView
        cancelLabel={t("Annuler l’envoi")}
        detailsAvailable={props.showTechnicalProgress}
        detailsOpenByDefault={props.detailsOpenByDefault}
        direction="up"
        facts={[
          { label: t("Écoulé"), value: formatElapsed(progress?.elapsedSeconds) },
          ...(props.directStorage ? [{ label: t("Destination"), value: "S3 / R2 direct" }] : []),
        ]}
        fileName={progress?.fileName ?? null}
        filePosition={fileIndex ? t("Fichier {fileIndex} sur {fileCount}", { fileIndex: Math.min(fileIndex, props.fileCount), fileCount: props.fileCount }) : tn(props.fileCount, "{fileCount} fichier || {fileCount} fichiers", { fileCount: props.fileCount })}
        metrics={[
          { label: t("Transféré"), value: `${formatSize(progress?.transferredBytes ?? 0)}${progress?.totalBytes ? ` / ${formatSize(progress.totalBytes)}` : ""}` },
          { label: t("Débit"), value: speed > 0 ? `${formatSize(speed)}/s` : t("Calcul…") },
          { label: t("Restant"), value: formatRemaining(progress?.estimatedRemainingSeconds) },
        ]}
        onCancel={props.onCancel}
        percent={progress?.progressPercent ?? 0}
        phaseKey={phase}
        phrases={UPLOAD_PHRASES[phase] ?? UPLOAD_PHRASES.preparing!}
        progress={progress}
        reconnecting={props.reconnecting ?? null}
        speed={speed}
      />
      <p className="transfer-leave-note">{t("Ne fermez pas cette page avant la création du lien.")}</p>
    </section>
  </main>;
}

/** Several wordings per step: rotated while a step lasts, so a long step never looks frozen. */
const UPLOAD_PHRASES: Record<string, string[]> = {
  preparing: [t("Préparation des fichiers…"), t("Lecture de votre sélection…"), t("Mise en ordre avant le départ…")],
  compressing: [t("Création de l’archive ZIP…"), t("Les fichiers sont rassemblés en un seul…"), t("Assemblage de l’archive…")],
  hashing: [t("Contrôle d’intégrité…"), t("Calcul de l’empreinte de chaque fichier…"), t("On s’assure que rien ne sera altéré…")],
  encrypting: [t("Chiffrement dans votre navigateur…"), t("La clé ne quitte pas cet appareil…"), t("Vos fichiers sont scellés avant le départ…")],
  reserving: [t("Réservation de l’espace de stockage…"), t("Préparation de la destination…")],
  transferring: [t("Envoi vers le stockage…"), t("Les données partent directement vers le stockage…"), t("Transfert en cours, tout se passe bien…"), t("Encore un peu de patience…")],
  finalizing: [t("Création du lien de partage…"), t("Dernières vérifications…"), t("Votre lien est presque prêt…")],
  completed: [t("Partage créé !")],
  failed: [t("Envoi interrompu.")],
};

/** Changes phrase every `everyMs` while the step stays the same; restarts at the first one on a real step change. */
export function useRotatingPhrase(phrases: string[], phaseKey: string, everyMs = 4500) {
  const [state, setState] = useState({ key: phaseKey, index: 0 });
  const index = state.key === phaseKey ? state.index : 0;
  useEffect(() => {
    if (phrases.length < 2) return;
    const timer = window.setInterval(() => setState((current) => ({ key: phaseKey, index: current.key === phaseKey ? (current.index + 1) % phrases.length : 1 })), everyMs);
    return () => window.clearInterval(timer);
  }, [phaseKey, phrases.length, everyMs]);
  return phrases[index % phrases.length] ?? phrases[0] ?? "";
}

/**
 * Shared progress screen for uploads and downloads (design system).
 * Liquid fill in the background; in front: the device ⇄ server scene, a modest percentage, the current step as a
 * sentence. The tank fills on the left; the figures, the speed curve and the actions stay on plain paper beside it.
 */
export function TransferProgressView(props: {
  direction: "up" | "down";
  percent: number;
  speed: number;
  phaseKey: string;
  phrases: string[];
  reconnecting: { offline: boolean } | null;
  fileName: string | null;
  filePosition: string;
  metrics: Array<{ label: string; value: string }>;
  facts: Array<{ label: string; value: string }>;
  progress: UploadProgress | null;
  detailsAvailable: boolean;
  detailsOpenByDefault: boolean;
  cancelLabel: string;
  onCancel(): void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(props.detailsOpenByDefault);
  const percent = Math.max(0, Math.min(100, props.percent));
  const rotating = useRotatingPhrase(props.phrases, props.phaseKey);
  const phrase = props.reconnecting
    ? (props.reconnecting.offline ? t("Hors ligne — reprise dès le retour du réseau…") : t("Connexion interrompue — reprise automatique…"))
    : rotating;
  const open = props.detailsAvailable && detailsOpen;
  return (
    <section
      aria-label={t("Progression {percent} %", { percent: Math.round(percent) })}
      className={`upload-vessel paper transfer-panel ${open ? "is-detailed" : ""} ${props.reconnecting ? "is-paused" : ""}`}
    >
      <div className="transfer-tank">
        <AdaptiveLiquidFill percent={percent} />
        <TransferScene direction={props.direction} done={percent >= 100} paused={Boolean(props.reconnecting)} speed={props.speed} />
        <div className="transfer-percent" role="progressbar" aria-label={t("Progression")} aria-valuemax={100} aria-valuemin={0} aria-valuenow={Math.round(percent)}>
          <strong>{Math.round(percent)}</strong><span>%</span>
        </div>
      </div>
      <div className="transfer-board">
        <header>
          <h2 className="transfer-phrase" key={phrase}>{phrase}</h2>
          <p className="transfer-file"><span>{props.fileName ?? t("Préparation")}</span><small>{props.filePosition}</small></p>
        </header>
        <dl className="transfer-metrics">
          {props.metrics.map((metric) => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}
        </dl>
        {open && (
          <div className="transfer-details">
            <SpeedChart direction={props.direction} progress={props.progress} />
            <dl className="transfer-facts">
              {props.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
            </dl>
          </div>
        )}
        <div className="progress-actions">
          {props.detailsAvailable && (
            <button aria-expanded={open} className="ds-button secondary" data-cursor="open" data-cursor-icon={open ? "−" : "+"} data-cursor-label={open ? t("Masquer") : t("Afficher")} onClick={() => setDetailsOpen((value) => !value)} type="button">
              <Icon name={open ? "eye-off" : "eye"} />{open ? t("Masquer la courbe") : t("Voir la courbe")}
            </button>
          )}
          <button className="ds-button danger" data-cursor="delete" data-cursor-icon={t("×")} data-cursor-label={t("Annuler")} onClick={props.onCancel} type="button"><Icon name="close" />{props.cancelLabel}</button>
        </div>
      </div>
    </section>
  );
}

export function TransferSuccessPage(props: { result: TransferResult; fileCount: number; bytes: number; onNewTransfer?: () => void; note?: string; mail?: ShareMailState | undefined }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);
  const [secretVisible, setSecretVisible] = useState(false);
  const [qrVisible, setQrVisible] = useState(false);
  const linkParts = splitShareUrl(props.result.shareUrl);
  const address = linkAddress(linkParts.publicPart);
  const encrypted = Boolean(linkParts.fragment);
  const copyFeedbackTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (copyFeedbackTimer.current !== null) window.clearTimeout(copyFeedbackTimer.current);
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.result.shareUrl);
      setCopied(true);
      setCopyError(false);
      if (copyFeedbackTimer.current !== null) window.clearTimeout(copyFeedbackTimer.current);
      copyFeedbackTimer.current = window.setTimeout(() => setCopied(false), 2600);
    } catch {
      setCopyError(true);
    }
  };
  return <main className="page transfer-flow-page">
    <section className="transfer-stage result-stage">
      <div className="result-mark" aria-hidden="true"><i><Icon name="check" /></i></div>
      <span className="eyebrow mono">{t("S3ALED / PARTAGE CRÉÉ")}</span>
      <h1>{t("Le lien est")}<br /><em>{t("prêt à partir.")}</em></h1>
      <p className="result-intro">{t("Le partage est scellé. Copiez ce lien et envoyez-le à la personne de votre choix.")}</p>
      <section className="result-link-card paper">
        <div className="result-link-heading">
          <span><small>{t("LIEN DE TÉLÉCHARGEMENT")}</small><b>{tn(props.fileCount, "{fileCount} fichier · {bytes} || {fileCount} fichiers · {bytes}", { fileCount: props.fileCount, bytes: formatSize(props.bytes) })}</b></span>
          <span className="result-ready">{t("Disponible")}</span>
        </div>
        <button aria-label={t("Copier le lien")} className="result-link-address" data-cursor={copied ? "success" : "select"} data-cursor-icon={copied ? "check" : "copy"} data-cursor-label={copied ? t("Copié") : t("Copier")} onClick={() => void copy()} type="button">
          <span className="result-link-host">{address.host}/</span>
          <strong className="result-link-token">{address.path}</strong>
        </button>
        {encrypted && <div className="result-link-key">
          <span className="result-link-key-chip"><Icon name="lock" />{t("Clé de déchiffrement incluse dans le lien")}</span>
          <button className="result-link-key-toggle" data-cursor="open" data-cursor-icon="eye" data-cursor-label={secretVisible ? t("Masquer") : t("Afficher")} onClick={() => setSecretVisible((current) => !current)} type="button">{secretVisible ? t("Masquer") : t("Afficher")}</button>
          <button className="result-link-key-toggle" onClick={() => void navigator.clipboard.writeText(new URLSearchParams(linkParts.fragment.slice(1)).get("key") ?? "").then(() => setKeyCopied(true)).catch(() => setCopyError(true))} type="button">{keyCopied ? t("Clé copiée") : t("Copier la clé seule")}</button>
          {secretVisible && <code className="result-link-key-value">{linkParts.fragment}</code>}
        </div>}
        <div className="result-link-actions">
          <button className="ds-button primary result-link-copy" data-cursor={copied ? "success" : "select"} data-cursor-icon={copied ? "check" : "copy"} data-cursor-label={copied ? t("Copié") : t("Copier")} onClick={() => void copy()} type="button">{copied ? <><Icon name="check" />{t("Lien copié")}</> : <><Icon name="copy" />{t("Copier le lien")}</>}</button>
          <button aria-pressed={qrVisible} className="ds-button secondary" data-cursor-label="QR code" onClick={() => setQrVisible((current) => !current)} type="button"><Icon name="qr" />{t("QR code")}</button>
        </div>
        {props.mail && <ShareMailPanel {...props.mail} />}
        {qrVisible && <div className="result-link-qr"><QRCodeSVG bgColor="#fff" fgColor="#151917" includeMargin size={180} value={props.result.shareUrl} /><p>{encrypted ? t("Scannez-le avec un téléphone pour ouvrir le lien complet, clé comprise.") : t("Scannez-le avec un téléphone pour ouvrir le lien complet.")}</p></div>}
        {copyError && <p className="copy-error" role="alert">{t("La copie automatique est bloquée. Sélectionnez le lien manuellement.")}</p>}
        {encrypted && <p className="result-security-note">{t("La clé fait partie du lien copié : seul celui qui a le lien complet peut ouvrir les fichiers. Elle n’est jamais enregistrée en clair sur le serveur.")}</p>}
      </section>
      {props.note && <p className="result-guest-note">{props.note}</p>}
      {props.onNewTransfer && <button className="new-transfer-button" data-cursor="navigate" data-cursor-icon="→" data-cursor-label={t("Nouvel envoi")} onClick={props.onNewTransfer} type="button"><span>{t("Préparer un nouvel envoi")}</span><i><Icon name="arrow-up-right" /></i></button>}
    </section>
  </main>;
}

/** "https://host/partie-perso" → host shown small, the custom part large. */
function linkAddress(link: string) {
  try {
    const url = new URL(link);
    return { host: url.host, path: decodeURIComponent(url.pathname.replace(/^\/+/, "")) };
  } catch { return { host: "", path: link }; }
}

function splitShareUrl(link: string) {
  const hashIndex = link.indexOf("#");
  return hashIndex < 0 ? { publicPart: link, fragment: "" } : { publicPart: link.slice(0, hashIndex), fragment: link.slice(hashIndex) };
}

export function TransferErrorPage(props: { message: string; onRetry(): void; onBack(): void }) {
  return <main className="page transfer-flow-page"><section className="transfer-stage error-stage"><div className="result-mark error" aria-hidden="true"><i>!</i></div><span className="eyebrow mono">{t("S3ALED / ENVOI INTERROMPU")}</span><h1>{t("L’envoi n’est pas")}<br /><em>{t("allé au bout.")}</em></h1><p className="result-intro">{props.message}</p><div className="error-actions"><button className="new-transfer-button" data-cursor="send" data-cursor-icon="→" data-cursor-label={t("Réessayer")} onClick={props.onRetry} type="button"><span>{t("Réessayer")}</span><i><Icon name="arrow-up-right" /></i></button><button className="back-to-builder" data-cursor="remove" data-cursor-icon="−" data-cursor-label={t("Revenir")} onClick={props.onBack} type="button">{t("Revenir aux réglages")}</button></div></section></main>;
}

export function AdaptiveLiquidFill({ percent }: { percent: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef(percent);
  const currentRef = useRef(percent);

  useEffect(() => {
    targetRef.current = percent;
    const container = containerRef.current;
    if (!container) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      currentRef.current = percent;
      setLiquidWaveProgress(container, percent);
      return;
    }
    let frame = 0;
    const animate = () => {
      const current = currentRef.current;
      const next = current + (percent - current) * 0.075;
      currentRef.current = Math.abs(percent - next) < 0.025 ? percent : next;
      setLiquidWaveProgress(container, currentRef.current);
      if (currentRef.current !== percent) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [percent]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const update = () => { updateLiquidWaveGeometry(container); setLiquidWaveProgress(container, targetRef.current); };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  return <div className="liquid-fill" ref={containerRef} aria-hidden="true"><LiquidWaveLayer className="back" /><LiquidWaveLayer className="middle" /><LiquidWaveLayer className="front" /></div>;
}

function LiquidWaveLayer({ className }: { className: string }) {
  return <span className={`wave ${className}`}><span className="wave-track"><svg className="wave-svg" preserveAspectRatio="none" aria-hidden="true"><path className="wave-shape" /></svg></span></span>;
}

function updateLiquidWaveGeometry(container: HTMLElement) {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const targetWidth = Math.max(readCssNumber(container, "--wave-target-width", 430), 180);
  const visibleCount = Math.max(1, Math.round(width / targetWidth));
  const waveWidth = width / visibleCount;
  const waveHeight = clamp(Math.min(waveWidth * 0.2, height * 0.34), 46, 150);
  const waveLift = clamp(waveHeight * 0.38, 18, height * 0.22);
  const repeatCount = visibleCount + 8;
  const geometry = createContinuousWavePath(waveWidth, waveHeight, repeatCount);
  container.style.setProperty("--wave-width", `${waveWidth.toFixed(3)}px`);
  container.style.setProperty("--wave-height", `${waveHeight.toFixed(3)}px`);
  container.style.setProperty("--wave-lift", `${waveLift.toFixed(2)}px`);
  container.style.setProperty("--wave-track-left", `${(-waveWidth * 4).toFixed(3)}px`);
  container.style.setProperty("--wave-track-width", `${geometry.totalWidth.toFixed(3)}px`);
  container.style.setProperty("--wave-cycle", `${waveWidth.toFixed(3)}px`);
  container.querySelectorAll<SVGSVGElement>(".wave-svg").forEach((svg) => {
    svg.setAttribute("viewBox", `0 0 ${geometry.totalWidth.toFixed(3)} ${waveHeight.toFixed(3)}`);
    svg.setAttribute("width", geometry.totalWidth.toFixed(3));
    svg.setAttribute("height", waveHeight.toFixed(3));
    svg.querySelector<SVGPathElement>(".wave-shape")?.setAttribute("d", geometry.path);
  });
}

function createContinuousWavePath(tileWidth: number, waveHeight: number, repeatCount: number) {
  const baseline = waveHeight * 0.378889;
  const totalWidth = tileWidth * repeatCount;
  const parts = [`M 0 ${baseline.toFixed(3)}`];
  for (let index = 0; index < repeatCount; index += 1) {
    const x = index * tileWidth;
    parts.push(`C ${(x + tileWidth * 0.1947678).toFixed(3)} ${baseline.toFixed(3)}`, `${(x + tileWidth * 0.256704).toFixed(3)} ${(-waveHeight * 0.000783).toFixed(3)}`, `${(x + tileWidth * 0.5079).toFixed(3)} 0`, `C ${(x + tileWidth * 0.758404).toFixed(3)} 0`, `${(x + tileWidth * 0.82103).toFixed(3)} ${baseline.toFixed(3)}`, `${(x + tileWidth).toFixed(3)} ${baseline.toFixed(3)}`);
  }
  parts.push(`L ${totalWidth.toFixed(3)} ${waveHeight.toFixed(3)}`, `L 0 ${waveHeight.toFixed(3)} Z`);
  return { path: parts.join(" "), totalWidth };
}

function setLiquidWaveProgress(container: HTMLElement, value: number) {
  const progress = clamp(value, 0, 100);
  const travel = container.clientHeight * progress / 100;
  container.style.setProperty("--wave-translate-y", `${-travel.toFixed(3)}px`);
  container.classList.toggle("started", progress > 0.15);
}

function readCssNumber(element: HTMLElement, variable: string, fallback: number) { const value = Number.parseFloat(getComputedStyle(element).getPropertyValue(variable)); return Number.isFinite(value) ? value : fallback; }
function clamp(value: number, minimum: number, maximum: number) { return Math.min(Math.max(value, minimum), maximum); }
function formatRemaining(value?: number | null) { if (value === null || value === undefined || !Number.isFinite(value)) return t("Calcul…"); if (value <= 1) return t("Quelques secondes"); return value < 60 ? `${Math.ceil(value)} s` : t("{value} min", { value: Math.ceil(value / 60) }); }
function formatElapsed(value?: number) { if (!value || value < 1) return "—"; return value < 60 ? `${Math.floor(value)} s` : t("{value} min {value2} s", { value: Math.floor(value / 60), value2: Math.floor(value % 60) }); }
