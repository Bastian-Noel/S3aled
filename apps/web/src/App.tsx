/**
 * @fileoverview Main Transfer & Upload Application Component (React).
 * 
 * Ce fichier est le composant principal du Frontend Web de S3aled pour l'envoi de fichiers.
 * Il orchestre :
 * - Le glisser-déposer de fichiers et répertoires (Dropzone).
 * - L'arborescence et la sélection fine du manifeste (Manifest, TreeBranch).
 * - Les options de transfert (protection par mot de passe, expiration, vérification d'intégrité).
 * - Le calcul d'estimation des coûts et crédits (CostSection, ReserveCard).
 * - Le flux complet d'exécution du transfert et l'écran de progression/confirmation.
 * 
 * @module @s3aled/web/App
 */

import { rich, t, tn } from "./i18n";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import type { BrowserFileInput } from "@s3aled/upload-client";
import {
  executeTransfer,
  formatFinancialAmount,
  friendlyApiError,
  isUnauthenticated,
  keyVaultApi,
  hasAuthenticatedSession,
  loadPublicConfig,
  loadSession,
  login,
  loginAsDevelopmentUser,
  requestEstimate,
  sessionOwnerPublicKeySpki,
  type CostEstimate,
  type CreditStatus,
  type DevelopmentAccess,
  type FinancialPresentation,
  type InterfaceConfig,
  type PublicUser,
  type TransferResult,
  type UploadProgress,
} from "./upload-api";
import {
  buildTree,
  collectSelectedFiles,
  demoFiles,
  formatAmount,
  formatSize,
  mergeSelectedFiles,
  pathsBelow,
  totalSize,
  worthZipping,
  type SelectedFile,
  fileFlags, filterTree, renameSelectedFile, sortTree, type TreeSort } from "./upload-model";
import {
  TransferErrorPage,
  TransferSuccessPage,
  UploadProgressPage,
} from "./upload-flow";
import { ControlNotice } from "./control-shell";
import { useI18n } from "./i18n";
import {
  AppHeader,
  CursorTarget,
  appPalettes,
  isAppPalette,
  type AppPalette,
} from "./app-shell";
import { PasswordInput, RoundedSwitch } from "./control-fields";
import { LoginPage } from "./components/login-page";
import { VaultWelcome } from "./components/key-vault";
import type { PasswordPolicy } from "./upload-api";
import { Dropzone } from "./components/dropzone";
import { Manifest, allDirectoryPaths, toggleSelected, toggleSet } from "./components/manifest";
import { Toast } from "./components/toast";
import { nameClipboardImages, readClipboard } from "./clipboard";
import { SendSettings, toIntegrityMode, type IntegrityChoice } from "./send-settings";
import { DeliverySettings, EMPTY_DELIVERY, MAX_RECIPIENTS, deliveryProblem, readAddresses, shareMailer, type Delivery, type ShareMailState } from "./share-mail";
import { Icon } from "./components/icon";
import { setFaviconProgress } from "./design/animated-favicon";
import { beginBrandBusy } from "./design/brand-motion";
import { keyLetter } from "./design/keyboard";
import { clearPendingSend, describeFiles, readPendingSend, sameFiles, type PendingSend } from "./pending-send";

type Palette = AppPalette;
type SessionState = "loading" | "authenticated" | "guest";

const devPreview = import.meta.env.DEV
  ? new URLSearchParams(window.location.search).get("preview")
  : null;
const previewFiles = devPreview ? demoFiles() : [];
const previewProgress: UploadProgress | null =
  devPreview === "upload" ? createPreviewProgress() : null;
const previewResult: TransferResult | null =
  devPreview === "success"
    ? {
        token: "preview",
        shareUrl: `${window.location.origin}/exemple-de-lien#key=cle-privee`,
        uploadedFiles: [],
      }
    : null;

/**
 * Primary Root Application Component for file upload & transfer creation.
 * Manages user session, transfer state, file manifest, estimation, and UI flow.
 */
export function App() {
  const { locale } = useI18n();
  const [sessionState, setSessionState] = useState<SessionState>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);
  const [config, setConfig] = useState<InterfaceConfig | null>(null);
  const [publicPresentation, setPublicPresentation] = useState<
    InterfaceConfig["presentation"] | null
  >(null);
  const [credits, setCredits] = useState<CreditStatus | null>(null);
  const [financial, setFinancial] = useState<FinancialPresentation | null>(null);
  const [appName, setAppName] = useState("S3aled");
  const [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy>();
  const [developmentAccess, setDevelopmentAccess] =
    useState<DevelopmentAccess>({ enabled: false });
  const [files, setFiles] = useState<SelectedFile[]>(previewFiles);
  const [picker, setPicker] = useState<"files" | "folder">("files");
  const [zip, setZip] = useState(false);
  const [zipDecision, setZipDecision] = useState<"zip" | "separate" | "auto" | "ask" | null>(
    null,
  );
  const [encryption, setEncryption] = useState(false);
  const [integrity, setIntegrity] = useState<IntegrityChoice>("fast");
  const [days, setDays] = useState<number | null>(7);
  const [customDays, setCustomDays] = useState(false);
  const [downloads, setDownloads] = useState<number | null>(10);
  const [customDownloads, setCustomDownloads] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [quote, setQuote] = useState<CostEstimate | null>(null);
  const [quoteState, setQuoteState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [toast, setToast] = useState<string | null>(null);
  // A send interrupted by a reload (app update, closed tab): offered for resume until done or dismissed.
  const [interrupted, setInterrupted] = useState<PendingSend | null>(() => (devPreview ? null : readPendingSend()));
  /** Last removal, restorable for 5 s from the undo toast. */
  const [undoRemoved, setUndoRemoved] = useState<{ items: SelectedFile[]; label: string } | null>(null);
  const [treeSort, setTreeSort] = useState<TreeSort>("name");
  const [treeQuery, setTreeQuery] = useState("");
  const [sending, setSending] = useState(devPreview === "upload");
  const [uploadReconnecting, setUploadReconnecting] = useState<{ offline: boolean } | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(
    previewProgress,
  );
  const [result, setResult] = useState<TransferResult | null>(previewResult);
  const [delivery, setDelivery] = useState<Delivery>(EMPTY_DELIVERY);
  const [deliveryInvalid, setDeliveryInvalid] = useState(false);
  const [shareMail, setShareMail] = useState<ShareMailState>();
  const [uploadError, setUploadError] = useState<string | null>(
    devPreview === "error"
      ? t("La connexion au stockage a été interrompue. Aucun fichier incomplet n’a été publié.")
      : null,
  );
  const [palette, setPalette] = useState<Palette>(
    () =>
      (localStorage.getItem("s3aled-palette") as Palette | null) ?? "herbier",
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** Two-step send: the first click arms the button ("Confirmer", green), the second one sends. */
  const [sendArmedAt, setSendArmedAt] = useState<number | null>(null);
  const [validationTarget, setValidationTarget] = useState<
    "files" | "settings" | null
  >(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const initializedDefaults = useRef(false);
  const uploadAbort = useRef<AbortController | null>(null);

  const refreshSession = useCallback(async () => {
    try {
      const loaded = await loadSession();
      setUser(loaded.user);
      setConfig(loaded.config);
      setCredits(loaded.credits);
      setFinancial(loaded.financial);
      if (
        isAppPalette(loaded.user.preferences.theme) &&
        !isAppPalette(localStorage.getItem("s3aled-palette"))
      )
        setPalette(loaded.user.preferences.theme);
      setSessionState("authenticated");
      if (!initializedDefaults.current) {
        initializedDefaults.current = true;
        const defaults = loaded.user.preferences.transferDefaults;
        setDays(
          Math.min(
            defaults.expiryDays,
            loaded.config.constraints.limits.maxShareExpiryDays,
          ),
        );
        setDownloads(
          defaults.maxDownloads === null &&
            !loaded.config.capabilities.unlimitedDownloads.allowed
            ? (loaded.config.constraints.limits.maxDownloadsPerTransfer ?? 10)
            : defaults.maxDownloads === null
              ? null
              : Math.min(
                  defaults.maxDownloads,
                  loaded.config.constraints.limits.maxDownloadsPerTransfer ??
                    defaults.maxDownloads,
                ),
        );
        // ZIP starts off: it is switched on automatically only for many small files (see the effect below).
        setZip(false);
        setEncryption(
          loaded.config.constraints.upload.encryptionPolicy === "REQUIRED" ||
            (defaults.encryptionEnabled &&
              loaded.config.capabilities.useEncryption.allowed),
        );
        setIntegrity(
          loaded.config.constraints.upload.integrityPolicy === "FORBIDDEN"
            ? "none"
            : toIntegrityChoice(
                loaded.config.constraints.upload.requiredIntegrityMode ??
                  defaults.integrityMode,
              ),
        );
      }
    } catch (error) {
      if (!isUnauthenticated(error)) setToast(friendlyApiError(error));
      setSessionState("guest");
      setUser(null);
      setConfig(null);
      setCredits(null);
      setFinancial(null);
    }
  }, []);

  useEffect(() => {
    void Promise.all([
      loadPublicConfig()
        .then((publicConfig) => {
          setAppName(publicConfig.branding.appName);
          setDevelopmentAccess(publicConfig.developmentAccess);
          setPasswordPolicy(publicConfig.passwordPolicy);
          setPublicPresentation(publicConfig.interface);
          if (publicConfig.branding.faviconUrl)
            setFavicon(publicConfig.branding.faviconUrl);
        })
        .catch(() => undefined),
      hasAuthenticatedSession().then((authenticated) =>
        authenticated ? refreshSession() : setSessionState("guest"),
      ),
    ]);
  }, [refreshSession]);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
    localStorage.setItem("s3aled-palette", palette);
  }, [palette]);
  useEffect(() => {
    const sync = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail;
      if (isAppPalette(value)) setPalette(value);
    };
    window.addEventListener("s3aled:palette", sync);
    return () => window.removeEventListener("s3aled:palette", sync);
  }, []);

  useEffect(() => {
    if (!undoRemoved) return;
    const timer = window.setTimeout(() => setUndoRemoved(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoRemoved]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const realFiles = useMemo<BrowserFileInput[]>(
    () => files.map(({ file, relativePath }) => ({ file, relativePath })),
    [files],
  );
  const bytes = totalSize(files);
  const tree = useMemo(() => buildTree(files), [files]);
  const visibleTree = useMemo(() => filterTree(sortTree(tree, treeSort), treeQuery), [tree, treeSort, treeQuery]);
  const maxFileBytes = config?.constraints.limits.maxFileSizeBytes ?? null;
  const flags = useMemo(() => fileFlags(files, maxFileBytes), [files, maxFileBytes]);
  const emailLimit = config?.capabilities.sendLinkEmail.allowed ? MAX_RECIPIENTS : 0;
  // A receipt is an e-mail too: same right, and an address to receive it.
  const receiptEmail = emailLimit ? user?.email ?? null : null;
  const receiptDefault = Boolean(user?.preferences.notifyOnDownload);
  useEffect(() => setDelivery((current) => ({ ...current, receipt: receiptDefault })), [receiptDefault]);
  const maxDays = config?.constraints.limits.maxShareExpiryDays ?? 365;
  const maxDownloads =
    config?.constraints.limits.maxDownloadsPerTransfer ?? null;
  const presentation = config?.presentation ?? publicPresentation;
  const allowFilePicker = true;
  // Le sélecteur de dossier n’a de sens que si les chemins relatifs sont acceptés par la politique effective.
  const allowFolderPicker = config?.constraints.upload.allowRelativePaths ?? true;
  const allowDragAndDrop = presentation?.allowDragAndDrop ?? true;
  const effectiveDays = days ?? 0;
  const fieldIssue =
    customDays && effectiveDays < 1
      ? t("Saisissez une durée personnalisée.")
      : customDownloads && (downloads === null || downloads < 1)
        ? t("Saisissez une limite de téléchargements.")
        : null;

  useEffect(() => {
    if (!config) return;
    const upload = config.constraints.upload;
    if (upload.encryptionPolicy === "FORBIDDEN") setEncryption(false);
    if (upload.encryptionPolicy === "REQUIRED") setEncryption(true);
    if (!config.capabilities.createZip.allowed) setZip(false);
    if (upload.integrityPolicy === "FORBIDDEN") setIntegrity("none");
    else if (upload.requiredIntegrityMode)
      setIntegrity(toIntegrityChoice(upload.requiredIntegrityMode));
    else if (
      upload.integrityPolicy === "REQUIRED" &&
      integrity === "none"
    )
      setIntegrity("fast");
  }, [config, integrity]);

  useEffect(() => {
    setQuote(null);
    if (
      sessionState !== "authenticated" ||
      !config ||
      files.length === 0 ||
      fieldIssue ||
      effectiveDays < 1
    ) {
      setQuoteState("idle");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteState("loading");
      requestEstimate(realFiles, {
        expiryDays: effectiveDays,
        maxDownloads: downloads,
        encrypted: encryption,
        zipBeforeUpload: zip,
      })
        .then((estimate) => {
          if (!controller.signal.aborted) {
            setQuote(estimate);
            setQuoteState("ready");
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            setQuoteState("error");
            setToast(friendlyApiError(error));
          }
        });
    }, 320);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    config,
    downloads,
    effectiveDays,
    encryption,
    fieldIssue,
    files.length,
    realFiles,
    sessionState,
    zip,
  ]);

  const fp = financial ?? (credits ? { display: { mode: credits.display.displayMode as "TOKENS" | "CURRENCY" | "HIDDEN", currency: credits.display.currency, tokenName: credits.display.tokenName, tokenSymbol: credits.display.tokenSymbol, displayUnitMicros: credits.display.displayUnitMicros } } : null);
  const displayUnitMicros = fp?.display.displayUnitMicros ?? quote?.display?.displayUnitMicros ?? 1_000_000;
  // The server quote is the only source of truth for pricing. Until it is
  // available, keep the amount unknown instead of presenting a local guess.
  const totalUnits = quote
    ? toUnits(quote.maximumLifecycleMicros, displayUnitMicros)
    : null;
  const availableUnits = financial?.wallet
    ? toUnits(financial.wallet.availableDisplayMicros, displayUnitMicros)
    : 0;
  const afterUnits = roundDisplayValue(
    Math.max(0, availableUnits - (totalUnits ?? 0)),
  );
  const consumedUnits = quote
    ? toUnits(quote.immediateMicros, displayUnitMicros)
    : 0;
  const blockedUnits = quote
    ? roundDisplayValue(
        Math.max(
          0,
          toUnits(quote.maximumLifecycleMicros, displayUnitMicros) -
            consumedUnits,
        ),
      )
    : 0;
  const fpMode = fp?.display.mode ?? "HIDDEN";
  // HIDDEN display: no amount anywhere. A balance ("solde après", shortfall) only exists for a prepaid wallet;
  // a track-only account (e.g. the superadmin) is only counted, nothing is debited.
  const showCost = fpMode !== "HIDDEN";
  const hasWallet = Boolean(financial?.wallet) && financial?.fundingMode === "PREPAID";
  const unitLabel =
    fpMode === "CURRENCY"
      ? (fp?.display.currency ?? "EUR")
      : (fp?.display.tokenName ?? t("unités"));
  const transferDefaults = user?.preferences.transferDefaults;
  const defaultDays = transferDefaults && config ? Math.min(transferDefaults.expiryDays, maxDays) : null;
  const defaultDownloads = !transferDefaults || !config
    ? undefined
    : transferDefaults.maxDownloads === null
      ? config.capabilities.unlimitedDownloads.allowed ? null : (maxDownloads ?? 10)
      : Math.min(transferDefaults.maxDownloads, maxDownloads ?? transferDefaults.maxDownloads);
  // afterUnits is floored at 0 for display; the shortfall must still be shown, not hidden behind "0".
  const shortfallUnits = financial?.wallet && totalUnits !== null
    ? roundDisplayValue(Math.max(0, totalUnits - availableUnits))
    : 0;
  const rulesSummary = downloads === null ? t("{effectiveDays} jours · illimité", { effectiveDays: effectiveDays || "—" }) : t("{effectiveDays} jours · {downloads} télécharg.", { effectiveDays: effectiveDays || "—", downloads });
  const issues = fieldIssue
    ? [fieldIssue]
    : validateSelection({
        files,
        config,
        user,
        days: effectiveDays,
        downloads,
        zip,
        encryption,
        integrity,
        sessionState,
      });
  // Blocking money checks, on the server's raw amounts (rounded display values could hide a 1-cent gap).
  const fundingIssue = (() => {
    if (!quote || !financial || financial.enforcementMode !== "BLOCK" || !files.length) return null;
    const required = quote.maximumLifecycleMicros;
    if (financial.wallet && required > financial.wallet.availableDisplayMicros) return t("Solde insuffisant pour ce partage.");
    if (!financial.wallet && financial.budget && required > financial.budget.remainingDisplayMicros)
      return t("Ce partage dépasserait le budget de la période.");
    return null;
  })();
  if (fundingIssue && !issues.includes(fundingIssue)) issues.push(fundingIssue);
  const canSend = issues.length === 0 && !sending && quoteState !== "loading";
  // ZIP rule: many small files → switched on automatically; otherwise off, and the dropzone asks.
  // A choice made by the user (zip / separate) is never overridden.
  const zipAllowedNow = config?.capabilities.createZip.allowed ?? false;
  const zipPolicyMax = config?.constraints.upload.maxZipSourceFiles ?? Infinity;
  useEffect(() => {
    // No files yet: keep a choice the user made (applied once files arrive); only drop the automatic one.
    if (!realFiles.length) { if (zipDecision !== "zip" && zipDecision !== "separate") { setZip(false); setZipDecision(null); } return; }
    if (zipDecision === "zip" || zipDecision === "separate" || zipDecision === "ask") return;
    const sizes = realFiles.map((item) => item.file.size);
    const manySmall =
      zipAllowedNow &&
      user?.preferences.transferDefaults.zipSuggestionEnabled !== false &&
      worthZipping(sizes) &&
      sizes.length <= zipPolicyMax;
    setZip(manySmall);
    setZipDecision(manySmall ? "auto" : null);
  }, [realFiles, zipAllowedNow, zipPolicyMax, zipDecision, user]);
  const armKey = `${files.length}:${bytes}:${effectiveDays}:${downloads}:${integrity}:${zip}:${encryption}:${quote?.id ?? ""}`;
  useEffect(() => setSendArmedAt(null), [armKey]);
  useEffect(() => {
    if (sendArmedAt === null) return;
    const timer = window.setTimeout(() => setSendArmedAt(null), 6000);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setSendArmedAt(null); };
    window.addEventListener("keydown", onKey);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKey); };
  }, [sendArmedAt]);
  /** Single entry point for the send button and Ctrl+Entrée. */
  const requestSend = () => {
    if (!canSend) { void startSend(); return; }
    const now = Date.now();
    if (sendArmedAt === null) {
      // Said at the first click: confirming, then being refused, would be one step too late.
      if (canSend && showDeliveryProblem()) return;
      setSendArmedAt(now);
      return;
    }
    // Ignore an accidental double-click: the confirmation needs a deliberate second click.
    if (now - sendArmedAt < 400) return;
    setSendArmedAt(null);
    void startSend();
  };

  const addFiles = useCallback((newFiles: SelectedFile[]) => {
    setFiles((current) => mergeSelectedFiles(current, newFiles));
    setZipDecision((current) => current);
    setValidationTarget(null);
    setToast(
      tn(newFiles.length, "{count} fichier ajouté. || {count} fichiers ajoutés.", { count: newFiles.length }),
    );
  }, []);

  useEffect(() => {
    if (!presentation?.allowClipboardPaste) return;
    const paste = (event: ClipboardEvent) => {
      if (!event.clipboardData?.files.length) return;
      event.preventDefault();
      addFiles(collectSelectedFiles(nameClipboardImages(event.clipboardData.files)));
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [addFiles, presentation?.allowClipboardPaste]);

  // Keyboard shortcuts (shown while Alt is held, see design/shortcuts.tsx): Ctrl+O add files, Ctrl+Entrée send, Suppr remove the selection.
  const shortcutState = useRef({ requestSend, removeSelected: () => removePaths([...selectedPaths]), hasSelection: selectedPaths.size > 0, sending });
  shortcutState.current = { requestSend, removeSelected: () => removePaths([...selectedPaths]), hasSelection: selectedPaths.size > 0, sending };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));
      const mod = event.ctrlKey || event.metaKey;
      const state = shortcutState.current;
      if (mod && !event.altKey && keyLetter(event) === "o" && !state.sending) {
        event.preventDefault();
        fileInput.current?.click();
      } else if (mod && event.key === "Enter" && !typing && !state.sending) {
        event.preventDefault();
        state.requestSend();
      } else if ((event.key === "Delete" || event.key === "Backspace") && !typing && !mod && state.hasSelection && !state.sending) {
        event.preventDefault();
        state.removeSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Tab icon shows the upload progress.
  useEffect(() => {
    setFaviconProgress(sending ? (progress?.progressPercent ?? 0) : null);
  }, [sending, progress?.progressPercent]);
  useEffect(() => () => setFaviconProgress(null), []);
  useEffect(() => (sending ? beginBrandBusy() : undefined), [sending]);
  // Leaving the page cancels an upload in progress: confirm first (full unload and in-app navigation alike).
  useEffect(() => {
    if (!sending) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const guard = (event: Event) => {
      if (!window.confirm(t("Un envoi est en cours. Quitter cette page l’annulera. Continuer ?"))) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("s3aled:navigate", guard);
    return () => { window.removeEventListener("beforeunload", warn); window.removeEventListener("s3aled:navigate", guard); };
  }, [sending]);

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length)
      addFiles(collectSelectedFiles(event.target.files));
    event.target.value = "";
  };

  const readClipboardFiles = async () => {
    if (!presentation?.allowClipboardPaste) return;
    try {
      addFiles(collectSelectedFiles(await readClipboard()));
    } catch (caught) {
      setToast(
        caught instanceof Error
          ? caught.message
          : t("Accès au presse-papiers refusé."),
      );
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.currentTarget.classList.remove("dragover");
    if (!allowDragAndDrop) {
      setToast(t("Le glisser-déposer est désactivé pour votre profil."));
      return;
    }
    addFiles(collectSelectedFiles(event.dataTransfer.files));
  };

  const removePaths = (paths: string[], label?: string) => {
    const matches = (item: SelectedFile) =>
      paths.some((path) => item.relativePath === path || item.relativePath.startsWith(`${path}/`));
    const removed = files.filter(matches);
    if (!removed.length) return;
    setFiles((current) => current.filter((item) => !matches(item)));
    setSelectedPaths(new Set());
    setSelectionMode(false);
    setToast(null);
    setUndoRemoved({
      items: removed,
      label: label ?? (removed.length === 1 ? t("« {value} » retiré.", { value: removed[0]!.relativePath.split("/").at(-1) }) : t("{count} fichiers retirés.", { count: removed.length })),
    });
  };
  /** Puts back only what the last removal took (files added since are kept). */
  const undoRemove = () => {
    if (!undoRemoved) return;
    setFiles((current) => mergeSelectedFiles(current, undoRemoved.items));
    setUndoRemoved(null);
  };
  const renameFile = (path: string, name: string): string | null => {
    const result = renameSelectedFile(files, path, name);
    if (typeof result === "string") return result;
    setFiles(result);
    setSelectedPaths(new Set());
    return null;
  };

  function showDeliveryProblem() {
    if (!deliveryProblem(delivery, emailLimit)) return false;
    setDeliveryInvalid(true);
    document.getElementById("delivery")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  }

  const startSend = async (ownerPublicKeySpki?: string) => {
    if (!canSend) {
      const target = files.length === 0 ? "files" : "settings";
      setValidationTarget(target);
      setToast(issues[0] ?? t("Complétez le partage avant l’envoi."));
      scrollToId(target === "files" ? "upload" : "settings");
      window.setTimeout(() => {
        if (target === "files")
          document.getElementById("dropzone")?.focus({ preventScroll: true });
        else
          document
            .querySelector<HTMLInputElement>(".custom-field.field-error input")
            ?.focus({ preventScroll: true });
      }, 480);
      return;
    }
    setValidationTarget(null);
    if (showDeliveryProblem()) return;
    if (!ownerPublicKeySpki) {
      try {
        ownerPublicKeySpki = sessionOwnerPublicKeySpki() ?? (await keyVaultApi.get())?.publicKeySpki;
        if (encryption && !ownerPublicKeySpki)
          throw new Error(t("Le coffre local n’est pas disponible. Choisissez votre phrase secrète dans Mon compte, Sécurité, ou reconnectez-vous une fois."));
      } catch (error) {
        setToast(friendlyApiError(error));
        return;
      }
    }
    setUploadError(null);
    setResult(null);
    setSending(true);
    setProgress({
      phase: "preparing",
      progressPercent: 0,
      transferredBytes: 0,
      totalBytes: realFiles.reduce((sum, item) => sum + item.file.size, 0),
      averageBytesPerSecond: 0,
      estimatedRemainingSeconds: null,
    });
    setUploadReconnecting(null);
    uploadAbort.current = new AbortController();
    try {
      const transfer = await executeTransfer({
        files: realFiles,
        linkLocale: locale,
        expiryDays: effectiveDays,
        maxDownloads: downloads,
        encrypted: encryption,
        integrityMode: toIntegrityMode(integrity),
        zip,
        ...(delivery.message.trim() ? { message: delivery.message.trim() } : {}),
        ...(receiptEmail ? { receipt: delivery.receipt } : {}),
        signal: uploadAbort.current.signal,
        onProgress: (next) => { setUploadReconnecting(null); setProgress(next); },
        onRetry: (info) => setUploadReconnecting({ offline: info.offline }),
        ...(ownerPublicKeySpki ? { ownerPublicKeySpki } : {}),
      });
      if (transfer.transferId) {
        const mailer = shareMailer({ transferId: transfer.transferId, token: transfer.token });
        const state: ShareMailState = { mailer, emailLimit, receiptEmail, receipt: delivery.receipt, encrypted: encryption };
        // The share exists whatever happens to the message: a failure is shown beside the link, ready to retry.
        if (delivery.send && emailLimit)
          await mailer.send(readAddresses(delivery.addresses).addresses, delivery.subject).then(({ sent }) => { state.sent = sent; }, (caught) => { state.error = friendlyApiError(caught); });
        setShareMail(state);
      }
      setResult(transfer);
      setInterrupted(null);
      setToast(delivery.send && emailLimit ? t("Partage prêt.") : t("Partage prêt. Le lien peut maintenant être envoyé."));
      setQuote(null);
      await refreshSession();
    } catch (error) {
      // Cancelled on purpose: nothing to resume later.
      if ((error as Error).name === "AbortError") { clearPendingSend(); setInterrupted(null); }
      if ((error as Error).name !== "AbortError") {
        const message = friendlyApiError(error);
        setUploadError(message);
        setToast(message);
      }
    } finally {
      setSending(false);
      uploadAbort.current = null;
    }
  };

  const resetTransfer = () => {
    setDelivery({ ...EMPTY_DELIVERY, receipt: receiptDefault });
    setDeliveryInvalid(false);
    setShareMail(undefined);
    setResult(null);
    setUploadError(null);
    setProgress(null);
    setFiles([]);
    setQuote(null);
    setSelectedPaths(new Set());
    setSelectionMode(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const acceptSession = (loaded: Awaited<ReturnType<typeof login>>) => {
    setUser(loaded.user);
    setConfig(loaded.config);
    setCredits(loaded.credits);
    setFinancial(loaded.financial);
    setSessionState("authenticated");
    const returnTo = new URLSearchParams(window.location.search).get(
      "returnTo",
    );
    if (
      returnTo?.startsWith("/") &&
      !returnTo.startsWith("//") &&
      returnTo !== "/"
    )
      window.location.assign(returnTo);
    else {
      const landing = landingPageUrl(loaded.config);
      if (landing !== "/") window.location.assign(landing);
    }
  };

  if (sessionState === "loading")
    return (
      <>
        <Scene />
        <div className="upload-auth-loading" role="status">
          {t("Chargement de votre espace…")}
        </div>
      </>
    );
  if (sessionState === "guest")
    return (
      <>
        <Scene />
        <LoginPage
          appName={appName}
          developmentAccess={developmentAccess}
          onSuccess={acceptSession}
        />
      </>
    );

  return (
    <>
      <Scene />
      {user && (
        <AppHeader
          appName={appName}
          user={user}
          config={config}
          credits={credits}
          financial={financial}
          onLogout={() => {
            setSessionState("guest");
            setUser(null);
            setConfig(null);
            setCredits(null);
            setFinancial(null);
          }}
        />
      )}
      {sending ? (
        <UploadProgressPage
          progress={progress}
          fileCount={files.length}
          showTechnicalProgress={true}
          detailsOpenByDefault={false}
          directStorage={config?.directStorage ?? false}
          reconnecting={uploadReconnecting}
          onCancel={() => uploadAbort.current?.abort()}
        />
      ) : result ? (
        <TransferSuccessPage
          result={result}
          fileCount={files.length}
          bytes={bytes}
          mail={shareMail}
          onNewTransfer={resetTransfer}
        />
      ) : uploadError ? (
        <TransferErrorPage
          message={uploadError}
          onRetry={() => void startSend()}
          onBack={() => setUploadError(null)}
        />
      ) : (
        <>
          <main className="page">
            {user && <VaultWelcome policy={passwordPolicy} user={user} />}
            <Hero
              limits={config ? {
                maxFileBytes: config.constraints.limits.maxFileSizeBytes,
                maxDays,
                maxDownloads,
              } : null}
            />
            <section className="upload-layout">
              <div className="upload-column">
                {interrupted && !sending && (
                  <ResumeBanner
                    filesMatch={sameFiles(interrupted.files, describeFiles(realFiles))}
                    onDismiss={() => { clearPendingSend(); setInterrupted(null); }}
                    onPick={() => fileInput.current?.click()}
                    onResume={() => {
                      // Same settings as the interrupted send, so its quote (and the parts on the server) are reused.
                      setDays(interrupted.settings.expiryDays);
                      setDownloads(interrupted.settings.maxDownloads);
                      setEncryption(interrupted.settings.encrypted);
                      setZip(interrupted.settings.zip);
                      setZipDecision(interrupted.settings.zip ? "zip" : "separate");
                      window.setTimeout(() => document.querySelector<HTMLButtonElement>(".send-button, [data-send-button]")?.focus(), 50);
                      setToast(t("Réglages de l’envoi interrompu rétablis. Appuyez sur Envoyer pour reprendre."));
                    }}
                    pending={interrupted}
                  />
                )}
                {sessionState === "authenticated" && config && !config.capabilities.upload.allowed && (
                  <ControlNotice title={t("Aucun envoi possible pour le moment")} tone="warning">
                    {capabilityMessage(config.capabilities.upload.reasonCode)}
                    {config.capabilities.upload.reasonCode === "STORAGE_QUOTA_EXCEEDED" && <> <a href="/transferts">{t("Voir mes partages")}</a></>}
                    {config.capabilities.upload.reasonCode?.startsWith("STORAGE_") && config.capabilities.upload.reasonCode !== "STORAGE_QUOTA_EXCEEDED" && user?.role === "SUPERADMIN" && <> <a href="/admin#storage-limits">{t("Voir les stockages")}</a></>}
                  </ControlNotice>
                )}
                <Dropzone
                  acceptsType={(mime) => acceptsMimeType(config?.constraints.upload ?? null, mime)}
                  picker={picker}
                  setPicker={setPicker}
                  fileCount={files.length}
                  zipDecision={zipDecision}
                  zipActive={zip}
                  onZip={(value) => {
                    setZip(value);
                    setZipDecision(value ? "zip" : "separate");
                    setValidationTarget(null);
                  }}
                  onResetZip={() => { setZip(false); setZipDecision("ask"); }}
                  onPick={() => {
                    if (picker === "folder")
                      folderInput.current?.click();
                    else
                      fileInput.current?.click();
                  }}
                  onDrop={handleDrop}
                  onPaste={() => void readClipboardFiles()}
                  pasteAllowed={presentation?.allowClipboardPaste ?? false}
                  fileAllowed={allowFilePicker}
                  folderAllowed={allowFolderPicker}
                  dragAllowed={allowDragAndDrop}
                  zipAllowed={config?.capabilities.createZip.allowed ?? false}
                  invalid={validationTarget === "files"}
                />
                {files.length > 0 && (
                  <Manifest
                    tree={tree}
                    fileCount={files.length}
                    bytes={bytes}
                    selectionMode={selectionMode}
                    selected={selectedPaths}
                    collapsed={collapsed}
                    onToggleSelection={() => {
                      setSelectionMode((value) => !value);
                      if (selectionMode) setSelectedPaths(new Set());
                    }}
                    onSelectAll={() => {
                      setSelectionMode(true);
                      setSelectedPaths(
                        new Set(files.map((item) => item.relativePath)),
                      );
                    }}
                    onCancelSelection={() => {
                      setSelectionMode(false);
                      setSelectedPaths(new Set());
                    }}
                    onRemoveSelected={() => removePaths([...selectedPaths])}
                    onTogglePath={(node) =>
                      setSelectedPaths((current) =>
                        toggleSelected(current, pathsBelow(node)),
                      )
                    }
                    onToggleFolder={(path) =>
                      setCollapsed((current) => toggleSet(current, path))
                    }
                    onCollapseAll={() =>
                      setCollapsed(new Set(allDirectoryPaths(tree)))
                    }
                    onRemove={(path) => removePaths([path])}
                    visibleTree={visibleTree}
                    flags={flags}
                    sort={treeSort}
                    query={treeQuery}
                    onSort={setTreeSort}
                    onQuery={setTreeQuery}
                    onRename={renameFile}
                    onRemoveSystem={() => {
                      const paths = [...flags].filter(([, list]) => list.includes("system")).map(([path]) => path);
                      removePaths(paths, tn(paths.length, "{count} fichier système retiré. || {count} fichiers système retirés.", { count: paths.length }));
                    }}
                    onAddFile={() => fileInput.current?.click()}
                    onAddFolder={() => folderInput.current?.click()}
                    onClear={() => {
                      if (files.length) setUndoRemoved({ items: files, label: tn(files.length, "Liste vidée ({count} fichier). || Liste vidée ({count} fichiers).", { count: files.length }) });
                      setFiles([]);
                      setSelectedPaths(new Set());
                      setSelectionMode(false);
                      setCollapsed(new Set());
                      setZipDecision(null);
                    }}
                    filePickerAllowed={allowFilePicker}
                    folderPickerAllowed={allowFolderPicker}
                  />
                )}
              </div>
              <ReserveCard
                bytes={bytes}
                count={files.length}
                cost={files.length && showCost ? totalUnits : null}
                showCost={showCost}
                unitLabel={unitLabel}
                rules={rulesSummary}
              />
            </section>
            <SendSettings
              config={config}
              encryption={encryption}
              zip={zip}
              integrity={integrity}
              days={days}
              customDays={customDays}
              downloads={downloads}
              customDownloads={customDownloads}
              maxDays={maxDays}
              defaultDays={defaultDays}
              adminEditable={user?.role === "SUPERADMIN" || user?.role === "ADMIN"}
              defaultDownloads={defaultDownloads}
              maxDownloads={maxDownloads}
              invalid={validationTarget === "settings"}
              onEncryption={() => {
                setEncryption((value) => !value);
                setValidationTarget(null);
              }}
              hasFiles={realFiles.length > 0}
              onZip={() => {
                setZip((value) => !value);
                setZipDecision(zip ? "separate" : "zip");
                setValidationTarget(null);
              }}
              onIntegrity={(value) => {
                setIntegrity(value);
                setValidationTarget(null);
              }}
              onDays={(value, custom) => {
                setDays(value);
                setCustomDays(custom);
                setValidationTarget(null);
              }}
              onDownloads={(value, custom) => {
                setDownloads(value);
                setCustomDownloads(custom);
                setValidationTarget(null);
              }}
            >
              <DeliverySettings
                canMessage
                emailLimit={emailLimit}
                invalid={deliveryInvalid}
                onChange={setDelivery}
                receiptEmail={receiptEmail}
                receiptNeedsEmail={emailLimit > 0 && !user?.email}
                value={delivery}
              />
            </SendSettings>
            <CostSection
              visible={showCost}
              hasFiles={files.length > 0}
              quoteState={quoteState}
              total={totalUnits}
              balance={availableUnits}
              consumed={consumedUnits}
              blocked={blockedUnits}
              after={afterUnits}
              shortfall={hasWallet ? shortfallUnits : 0}
              downloads={downloads}
              unitLabel={unitLabel}
              quote={quote}
              showBreakdown={false}
              financial={financial}
            />
          </main>
          <ValidationBar
            count={files.length}
            bytes={bytes}
            days={effectiveDays}
            downloads={downloads}
            integrity={integrity}
            zip={zip}
            encryption={encryption}
            cost={files.length && showCost ? totalUnits : null}
            showCost={showCost}
            after={afterUnits}
            shortfall={files.length && hasWallet ? shortfallUnits : 0}
            hasWallet={hasWallet}
            unitLabel={unitLabel}
            incomplete={!canSend}
            blockedReason={canSend ? null : (issues[0] ?? null)}
            armed={sendArmedAt !== null}
            sending={sending}
            progress={progress}
            picker={picker}
            onPick={() => (picker === "folder" ? folderInput : fileInput).current?.click()}
            onCost={() => scrollToId("cost-section")}
            onJump={focusSetting}
            onSend={requestSend}
            onDisarm={() => setSendArmedAt(null)}
            onCancel={() => uploadAbort.current?.abort()}
          />
        </>
      )}
      <PaletteControl
        palette={palette}
        open={paletteOpen}
        raised={!sending && !result && !uploadError}
        onToggle={() => setPaletteOpen((value) => !value)}
        onChoose={(value) => {
          setPalette(value);
          setPaletteOpen(false);
        }}
      />
      {undoRemoved ? (
        <Toast action={{ label: t("Annuler"), onClick: undoRemove }} message={undoRemoved.label} />
      ) : toast && <Toast message={toast} />}
      <input
        ref={fileInput}
        hidden
        multiple
        type="file"
        onChange={handleFiles}
      />
      <input
        ref={folderInput}
        hidden
        multiple
        type="file"
        onChange={handleFiles}
        {...({ webkitdirectory: "" } as Record<string, string>)}
      />
    </>
  );
}

function Scene() {
  return (
    <>
      <div aria-hidden="true" className="scene">
        <div className="wash wash-a" />
        <div className="wash wash-b" />
        <div className="wash wash-c" />
      </div>
      <div aria-hidden="true" className="grain" />
    </>
  );
}

function Hero(props: { limits: { maxFileBytes: number; maxDays: number; maxDownloads: number | null } | null }) {
  const { messages } = useI18n();
  return (
    <section className="hero is-compact" id="upload">
      {/* The page title stays for screen readers and the document outline; visually the dropzone is the title. */}
      <h1 className="sr-only">{messages.upload.hero.title} {messages.upload.hero.titleAccent}</h1>
      {props.limits && (
        <div className="limits-band" aria-label={t("Limites de votre compte")}>
          <span><Icon name="file" />{" "}{rich(t("<0>{maxFileBytes}</0> par fichier", { maxFileBytes: formatSize(props.limits.maxFileBytes) }), [(text) => <b>{text}</b>])}</span>
          <span><Icon name="clock" />{" "}{rich(t("lien valable <0>{maxDays} jours</0> max.", { maxDays: props.limits.maxDays }), [(text) => <b>{text}</b>])}</span>
          <span><Icon name="download" />{" "}{props.limits.maxDownloads === null ? rich(t("<0>illimités</0> téléchargements"), [(text) => <b>{text}</b>]) : rich(t("<0>{maxDownloads}</0> téléchargements max.", { maxDownloads: props.limits.maxDownloads }), [(text) => <b>{text}</b>])}</span>
          <a data-cursor="navigate" data-cursor-icon="→" data-cursor-label={t("Mes limites")} href="/compte">
            {t("Mes limites")}{" "}<Icon name="arrow-right" />
          </a>
        </div>
      )}
    </section>
  );
}
/** "Par défaut : 7 jours", or a reset button once the user picked something else. */
function ReserveCard(props: {
  bytes: number;
  count: number;
  cost: number | null;
  showCost: boolean;
  unitLabel: string;
  rules: string;
}) {
  return (
    <aside className="reserve-card paper reveal is-visible">
      <span className="eyebrow mono">{t("VOTRE ENVOI")}</span>
      <div className="transfer-glance">
        <span>
          <b>{props.count ? formatSize(props.bytes) : "—"}</b>
          <small>{t("volume")}</small>
        </span>
        <span>
          <b>{props.showCost ? formatAmount(props.cost, props.unitLabel) : t("Privé")}</b>
          <small>{props.showCost ? t("coût maximal") : t("estimation masquée")}</small>
        </span>
      </div>
      <div className="glance-meta">
        <span>
          {props.count
            ? tn(props.count, "{count} fichier || {count} fichiers", { count: props.count })
            : t("Aucun fichier")}
        </span>
        <span>{props.rules}</span>
      </div>
    </aside>
  );
}

function CostSection(props: {
  visible: boolean;
  hasFiles: boolean;
  quoteState: string;
  total: number | null;
  balance: number;
  consumed: number;
  blocked: number;
  after: number;
  /** Amount missing from the wallet for the maximum cost (0 when it fits). */
  shortfall: number;
  /** Download limit chosen (null = unlimited); splits the download budget into a per-download price. */
  downloads: number | null;
  unitLabel: string;
  quote: CostEstimate | null;
  showBreakdown: boolean;
  financial: FinancialPresentation | null;
}) {
  if (!props.visible) return null;
  const fundingMode = props.financial?.fundingMode ?? "PREPAID";
  const displayMode = props.financial?.display.mode ?? "HIDDEN";

  // §13.2 — HIDDEN : conserver uniquement les validations non financières.
  if (displayMode === "HIDDEN") return null;

  const quote = props.quote;
  const displayUnitMicros = quote?.display.displayUnitMicros ?? 1;
  const fmt = (value: number | null) => formatAmount(value, props.unitLabel);
  const fmtMicros = (micros: number) => fmt(toUnits(micros, displayUnitMicros));
  const toDisplay = fmtMicros;
  const immediateMicros = quote?.immediateMicros ?? 0;
  const cycleMicros = quote
    ? Math.max(0, quote.maximumLifecycleMicros - quote.immediateMicros)
    : 0;
  const grossDownloadMicros = quote
    ? Math.max(0, quote.maximumDownloadMicros + quote.downloadDiscountMicros)
    : 0;
  const floorMicros = quote
    ? Math.max(
        0,
        quote.maximumLifecycleMicros -
          (quote.immediateMicros + quote.storageMicros + quote.maximumDownloadMicros),
      )
    : 0;
  const makeLine = (
    id: string,
    label: string,
    value: number,
    detail: string,
    negative = false,
  ) =>
    value > 0 ? { id, label, value, detail, negative } : null;
  const immediateLines = quote
    ? [
        makeLine(
          "upload",
          t("Téléversement"),
          quote.uploadMicros,
          t("Volume envoyé vers le stockage configuré."),
        ),
        makeLine(
          "operations",
          t("Opérations techniques"),
          quote.operationMicros,
          t("Création, multipart et opérations S3/R2."),
        ),
        makeLine(
          "fixed",
          t("Forfait de partage"),
          quote.fixedMicros,
          t("Montant fixe défini par la tarification active."),
        ),
      ].filter((line): line is NonNullable<typeof line> => Boolean(line))
    : [];
  const cycleLines = quote
    ? [
        makeLine(
          "storage",
          t("Stockage pendant la durée"),
          quote.storageMicros,
          t("Réservation liée à la date d'expiration."),
        ),
        makeLine(
          "downloads",
          t("Téléchargements prévus"),
          grossDownloadMicros,
          t("Plafond configuré, avant la réduction éventuelle."),
        ),
        makeLine(
          "discount",
          t("Réduction téléchargements"),
          quote.downloadDiscountMicros,
          t("Déduite du poste téléchargements."),
          true,
        ),
        makeLine(
          "floor",
          t("Plancher tarifaire"),
          floorMicros,
          t("Minimum appliqué lorsque le détail est inférieur au seuil configuré."),
        ),
      ].filter((line): line is NonNullable<typeof line> => Boolean(line))
    : [];
  const hasBreakdownLines = immediateLines.length > 0 || cycleLines.length > 0;
  const status = !props.hasFiles
    ? t("Ajoutez des fichiers")
    : props.quoteState === "loading"
      ? t("Calcul sécurisé…")
      : props.quoteState === "error"
        ? t("Calcul indisponible")
        : t("Calculé en direct");

  // §13.2 — Texte et blocs conditionnels selon fundingMode.
  const headingByMode = {
    TRACK_ONLY: {
      title: t("Coût de l’envoi"),
      subtitle: t("Votre compte est suivi sans limite financière."),
    },
    PREPAID: {
      title: t("Coût de l’envoi"),
      subtitle: t("Calculé par le serveur avec vos réglages actuels. Rien n’est débité avant de confirmer."),
    },
    POSTPAID: {
      title: t("Coût de l’envoi"),
      subtitle: t("Ce montant s’ajoute à la facture estimée de la période en cours."),
    },
  } as const satisfies Record<string, { title: string; subtitle: string }>;
  const heading = headingByMode[fundingMode as keyof typeof headingByMode] ?? headingByMode.PREPAID;

  // §13.2 — Pour TRACK_ONLY, ne pas afficher le bloc solde/après.
  const showWalletImpact = fundingMode === "PREPAID" && Boolean(props.financial?.wallet);
  // Pour POSTPAID, afficher uniquement l'estimation du total de période.
  const showPostpaidEstimate = fundingMode === "POSTPAID";

  return (
    <section
      className="consumption-section reveal is-visible compact-cost"
      id="cost-section"
    >
      <div className="consumption-heading">
        <h2 className="reveal-lines">
          <span>{heading.title}</span>
        </h2>
        <p>{heading.subtitle}</p>
      </div>

      <div className={`usage-sheet paper cost-receipt ${props.shortfall > 0 ? "has-shortfall" : ""}`}>
        <header className="usage-sheet-header">
          <div>
            <span className="cost-receipt-label">
              {fundingMode === "TRACK_ONLY" ? t("Coût suivi") : fundingMode === "POSTPAID" ? t("Ajouté à la période") : t("Montant maximal")}
            </span>
            <div className="usage-total">
              <b>{props.hasFiles ? fmt(props.total) : "—"}</b>
            </div>
          </div>
          <span className="live-status">{status}</span>
        </header>

        {quote && props.hasFiles && (
          <dl className="cost-split">
            <div>
              <dt><Icon name="arrow-up" />{" "}{t("Envoi")}</dt>
              <dd>{fmtMicros(immediateMicros)}</dd>
              <small>{t("téléversement et frais fixes")}</small>
            </div>
            <div>
              <dt><Icon name="download" />{" "}{t("Par téléchargement")}</dt>
              <dd>{props.downloads && props.downloads > 0 ? fmtMicros(Math.round(Math.max(0, quote.maximumDownloadMicros) / props.downloads)) : "—"}</dd>
              <small>{props.downloads && props.downloads > 0 ? t("× {downloads} au plus", { downloads: props.downloads }) : t("non plafonné")}</small>
            </div>
            <div className="is-max">
              <dt><Icon name="shield-check" />{" "}{t("Maximum")}</dt>
              <dd>{fmtMicros(quote.maximumLifecycleMicros)}</dd>
              <small>{fundingMode === "PREPAID" ? t("ne sera jamais dépassé") : t("stockage et téléchargements inclus")}</small>
            </div>
          </dl>
        )}

        {fundingMode === "TRACK_ONLY" ? (
          <p className="cost-receipt-note">{t("Rien n’est prélevé ni bloqué : le coût est seulement enregistré pour le suivi.")}</p>
        ) : quote && props.hasFiles ? (
          <dl className="cost-lines">
            <div>
              <dt><b>{fundingMode === "POSTPAID" ? t("Ajouté à votre facture") : t("Débité à l’envoi")}</b><small>{t("Téléversement et frais fixes.")}</small></dt>
              <dd>{fmtMicros(immediateMicros)}</dd>
            </div>
            {cycleMicros > 0 && fundingMode !== "POSTPAID" && (
              <div>
                <dt>
                  <b>{t("Mis de côté")}</b>
                  <small>{t("Stockage et téléchargements prévus. Rendu s’il n’est pas utilisé.")}</small>
                </dt>
                <dd>{fmtMicros(cycleMicros)}</dd>
              </div>
            )}
            {showWalletImpact && (
              <div className="cost-line-balance">
                <dt><b>{t("Votre solde")}</b><small>{t("Avant l’envoi, puis après le montant maximal.")}</small></dt>
                <dd>{fmt(props.balance)} <Icon name="arrow-right" /> {fmt(props.after)}</dd>
              </div>
            )}
          </dl>
        ) : null}

        {props.shortfall > 0 && props.hasFiles && (
          <p className="cost-shortfall" role="alert">
            <Icon name="alert" />
            <span>
              {rich(t("<0>Solde insuffisant : il manque {shortfall}.</0> Réduisez la durée ou le nombre de téléchargements, ou", { shortfall: fmt(props.shortfall) }), [(text) => <b>{text}</b>])}{" "}
              <a href="/compte?section=credits">{t("demandez des crédits")}</a>.
            </span>
          </p>
        )}
        {quote && props.hasFiles && !hasBreakdownLines && fundingMode !== "TRACK_ONLY" && (
          <p className="cost-receipt-note">{t("Aucun tarif n’est configuré : cet envoi ne coûte rien.")}</p>
        )}
      </div>

      {fundingMode !== "TRACK_ONLY" && (
        <div className="cost-breakdown-host">
          {props.showBreakdown && props.quote && (
            <div className="cost-breakdown" aria-label={t("Détail du coût estimé")}>
              {hasBreakdownLines ? (
                <>
                  {immediateLines.length > 0 && (
                    <section className="cost-breakdown-group">
                      <header>
                        <b>{fundingMode === "POSTPAID" ? t("Ajouté à la période") : t("Pris maintenant")}</b>
                        <small>{t("Débité à la confirmation")}</small>
                      </header>
                      {immediateLines.map((line) => (
                        <div className="cost-breakdown-row" key={line.id}>
                          <span>
                            <b>{line.label}</b>
                            <small>{line.detail}</small>
                          </span>
                          <strong>{toDisplay(line.value)}</strong>
                        </div>
                      ))}
                    </section>
                  )}
                  {cycleLines.length > 0 && fundingMode !== "POSTPAID" && (
                    <section className="cost-breakdown-group">
                      <header>
                        <b>{t("Provision temporaire")}</b>
                        <small>{t("Conservée jusqu'à expiration ou jusqu'à la limite choisie")}</small>
                      </header>
                      {cycleLines.map((line) => (
                        <div className="cost-breakdown-row" key={line.id}>
                          <span>
                            <b>{line.label}</b>
                            <small>{line.detail}</small>
                          </span>
                          <strong className={line.negative ? "is-negative" : undefined}>
                            {line.negative ? "−" : ""}{toDisplay(line.value)}
                          </strong>
                        </div>
                      ))}
                    </section>
                  )}
                </>
              ) : (
                <p className="cost-empty">{t("Aucun poste tarifaire n'est configuré pour cet envoi.")}</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ValidationBar(props: {
  count: number;
  bytes: number;
  days: number;
  downloads: number | null;
  integrity: IntegrityChoice;
  zip: boolean;
  encryption: boolean;
  cost: number | null;
  showCost: boolean;
  after: number;
  shortfall: number;
  hasWallet: boolean;
  unitLabel: string;
  incomplete: boolean;
  /** Why sending is impossible right now, shown on the cursor and under the button. */
  blockedReason: string | null;
  armed: boolean;
  sending: boolean;
  progress: UploadProgress | null;
  picker: "files" | "folder";
  onPick(): void;
  onCost(): void;
  onJump(settingId: string): void;
  onSend(): void;
  onDisarm(): void;
  onCancel(): void;
}) {
  const phase = props.progress ? phaseLabel(props.progress.phase) : "";
  const sendMode = props.sending
    ? "delete"
    : props.incomplete
      ? "disabled"
      : props.armed ? "success" : "send";
  const sendLabel = props.sending
    ? t("Annuler")
    : props.incomplete
      ? (props.blockedReason ?? t("Compléter"))
      : props.armed ? t("Cliquer pour confirmer") : t("Envoyer");
  const jump = useSettingsJump();
  const sendIcon = props.sending ? t("×") : props.incomplete ? "!" : props.armed ? "✓" : "→";
  return (
    <section
      aria-label={t("Validation du partage")}
      className={`validation-bar paper ${props.sending ? "is-uploading" : ""}`}
    >
      {!props.count && !props.sending ? <button
        className="validation-status is-empty"
        data-cursor="add"
        data-cursor-icon="+"
        data-cursor-label={t("Choisir")}
        onClick={props.onPick}
        type="button"
      >
        <span className="ready-mark is-empty"><Icon name={props.picker === "folder" ? "folder-plus" : "file-plus"} /></span>
        <span><b>{props.picker === "folder" ? t("Ajouter un dossier") : t("Ajouter des fichiers")}</b><small>{t("Aucun fichier choisi")}</small></span>
      </button> : <div className="validation-status">
        <span className={`ready-mark ${!props.sending && props.count && props.blockedReason ? "is-blocked" : ""}`}>
          {props.sending
            ? Math.round(props.progress?.progressPercent ?? 0)
            : <Icon name={props.blockedReason ? "alert" : "check"} />}
        </span>
        <div>
          <b>
            {props.sending
              ? phase
              : (props.blockedReason ? tn(props.count, "{count} fichier || {count} fichiers", { count: props.count }) : tn(props.count, "{count} fichier prêt || {count} fichiers prêts", { count: props.count }))}
          </b>
          <small className={!props.sending && props.count && props.blockedReason ? "is-blocked" : undefined}>
            {!props.sending && props.count && props.blockedReason
              ? props.blockedReason
              : props.sending
              ? `${props.progress?.fileName ?? t("Préparation")} · ${formatSpeed(props.progress?.averageBytesPerSecond ?? 0)}${props.progress?.estimatedRemainingSeconds ? ` · ${formatEta(props.progress.estimatedRemainingSeconds)}` : ""}`
              : formatSize(props.bytes)}
          </small>
        </div>
      </div>}
      <div aria-label={t("Aperçu des réglages")} className="settings-preview">
        {[
          { id: "setting-encryption", label: t("Chiffrement"), value: props.encryption ? t("Oui") : t("Non") },
          { id: "setting-integrity", label: t("Contrôle"), value: { strong: t("Fort"), fast: t("Rapide"), none: t("Aucun") }[props.integrity] },
          { id: "setting-expiry", label: t("Expire dans"), value: t("{days} jours", { days: props.days }) },
          { id: "setting-downloads", label: t("Limite"), value: props.downloads === null ? t("Illimitée") : t("{downloads} fois", { downloads: props.downloads }) },
          { id: "setting-zip", label: "ZIP", value: props.zip ? t("Oui") : t("Non") },
        ].map((item) => (
          <button
            data-cursor="navigate"
            data-cursor-icon="↓"
            data-cursor-label={t("Modifier : {label}", { label: item.label.toLowerCase() })}
            key={item.id}
            onClick={() => props.onJump(item.id)}
            type="button"
          >
            <small>{item.label}</small>
            <b>{item.value}</b>
          </button>
        ))}
      </div>
      <button
        className="cost-link"
        data-cursor="navigate"
        data-cursor-icon="↓"
        data-cursor-label={t("Voir le calcul")}
        disabled={!props.showCost}
        onClick={props.onCost}
        type="button"
      >
        <span>{!props.showCost ? t("Estimation masquée") : props.hasWallet ? t("Coût maximal") : t("Coût suivi")}</span>
        <b>{props.showCost ? formatAmount(props.cost, props.unitLabel) : t("Privé")}</b>
        {props.showCost && props.cost !== null && props.hasWallet && (
          props.shortfall > 0
            ? <small className="is-shortfall">{t("Il manque {shortfall}", { shortfall: formatAmount(props.shortfall, props.unitLabel) })}</small>
            : <small>{t("Solde après : {after}", { after: formatAmount(props.after, props.unitLabel) })}</small>
        )}
        <i><Icon name="arrow-down" /></i>
      </button>
      {props.armed ? (
        <button
          className="settings-link is-disarm"
          data-cursor="remove"
          data-cursor-icon={t("×")}
          data-cursor-label={t("Annuler la confirmation")}
          onClick={props.onDisarm}
          type="button"
        >
          <span>{t("Annuler")}</span>
          <i><Icon name="close" /></i>
        </button>
      ) : (
        <button
          className="settings-link"
          data-cursor="navigate"
          data-cursor-icon={jump.up ? "↑" : "↓"}
          data-cursor-label={jump.label}
          onClick={() => scrollToId(jump.id)}
          type="button"
        >
          <span>{jump.label}</span>
          <i><Icon name={jump.up ? "arrow-up" : "arrow-down"} /></i>
        </button>
      )}
      <button
        aria-live="polite"
        className={`send-button ${props.armed ? "is-armed" : ""}`}
        data-cursor={sendMode}
        data-cursor-icon={sendIcon}
        data-cursor-label={sendLabel}
        data-incomplete={props.incomplete}
        aria-keyshortcuts={props.sending ? undefined : "Control+Enter"}
        data-tooltip={!props.sending && props.armed ? t("Cliquez à nouveau pour lancer l’envoi") : undefined}
        onClick={props.sending ? props.onCancel : props.onSend}
        type="button"
      >
        <span>{props.sending ? t("Annuler") : props.armed ? t("Confirmer") : t("Envoyer")}</span>
        <i><Icon name={props.sending ? "close" : props.armed ? "check" : "arrow-right"} /></i>
      </button>
      {props.sending && (
        <span className="upload-progress-track">
          <i style={{ width: `${props.progress?.progressPercent ?? 0}%` }} />
        </span>
      )}
    </section>
  );
}

function PaletteControl(props: {
  palette: Palette;
  open: boolean;
  raised: boolean;
  onToggle(): void;
  onChoose(value: Palette): void;
}) {
  const { messages } = useI18n();
  const labels: Record<Palette, string> = messages.upload.palette.names;
  const restore = () => {
    document.documentElement.dataset.palette = props.palette;
  };
  return (
    <aside
      className={`palette-control paper ${props.open ? "open" : ""} ${props.raised ? "above-summary" : ""}`}
      onPointerLeave={restore}
    >
      <CursorTarget
        interaction={{
          intent: "open",
          icon: props.open ? "−" : "+",
          label: messages.upload.palette.label,
        }}
      >
        <button
          aria-expanded={props.open}
          className="palette-trigger"
          onClick={props.onToggle}
          type="button"
        >
          <span className="palette-dots">
            <i />
            <i />
            <i />
          </span>
          <span>{messages.upload.palette.label}</span>
          <i className="palette-chevron"><Icon name="chevron-up" /></i>
        </button>
      </CursorTarget>
      <div className="palette-menu">
        {appPalettes.map((palette) => (
          <CursorTarget
            interaction={{
              intent: "select",
              icon: props.palette === palette ? "✓" : "+",
              label: labels[palette],
            }}
            key={palette}
          >
            <button
              className={props.palette === palette ? "selected" : ""}
              onClick={() => props.onChoose(palette)}
              onFocus={() => {
                document.documentElement.dataset.palette = palette;
              }}
              onPointerEnter={() => {
                document.documentElement.dataset.palette = palette;
              }}
              onPointerLeave={restore}
              type="button"
            >
              <span className={`swatch ${palette}`} />
              <b>{labels[palette]}</b>
            </button>
          </CursorTarget>
        ))}
      </div>
    </aside>
  );
}
/** Drag-time check: only the MIME type is known before the drop (names and sizes come after). */
function acceptsMimeType(upload: { fileFilterMode: string; allowedMimeTypes: string[]; blockedMimeTypes: string[] } | null, mime: string) {
  if (!upload || !mime || upload.fileFilterMode === "DISABLED") return true;
  const match = (pattern: string) => pattern === mime || (pattern.endsWith("/*") && mime.startsWith(pattern.slice(0, -1)));
  if (upload.fileFilterMode === "BLOCK") return !upload.blockedMimeTypes.some(match);
  return upload.allowedMimeTypes.length === 0 || upload.allowedMimeTypes.some(match);
}

function validateSelection(input: {
  files: SelectedFile[];
  config: InterfaceConfig | null;
  user: PublicUser | null;
  days: number;
  downloads: number | null;
  zip: boolean;
  encryption: boolean;
  integrity: IntegrityChoice;
  sessionState: SessionState;
}): string[] {
  if (input.sessionState !== "authenticated")
    return [t("Connectez-vous pour créer ce partage.")];
  if (!input.config?.capabilities.upload.allowed)
    return [capabilityMessage(input.config?.capabilities.upload.reasonCode)];
  if (!input.config.capabilities.createTransfer.allowed)
    return [
      capabilityMessage(input.config.capabilities.createTransfer.reasonCode),
    ];
  if (!input.files.length) return [t("Ajoutez au moins un fichier.")];
  if (
    input.days < 1 ||
    input.days > input.config.constraints.limits.maxShareExpiryDays
  )
    return [
      t("Choisissez une expiration entre 1 et {maxShareExpiryDays} jours.", { maxShareExpiryDays: input.config.constraints.limits.maxShareExpiryDays }),
    ];
  if (
    input.downloads === null &&
    !input.config.capabilities.unlimitedDownloads.allowed
  )
    return [t("Les téléchargements illimités ne sont pas autorisés.")];
  if (
    input.downloads !== null &&
    input.config.constraints.limits.maxDownloadsPerTransfer !== null &&
    input.downloads > input.config.constraints.limits.maxDownloadsPerTransfer
  )
    return [t("La limite de téléchargements dépasse celle de votre compte.")];
  if (input.files.length > input.config.constraints.limits.maxFilesPerTransfer)
    return [
      t("Ce partage est limité à {maxFilesPerTransfer} fichiers.", { maxFilesPerTransfer: input.config.constraints.limits.maxFilesPerTransfer }),
    ];
  const actualBytes = input.files.reduce(
    (sum, item) => sum + item.file.size,
    0,
  );
  if (actualBytes > input.config.constraints.limits.maxTransferBytes)
    return [t("Le volume total dépasse la limite de votre compte.")];
  if (
    input.files.some(
      (item) =>
        item.file.size > input.config!.constraints.limits.maxFileSizeBytes,
    )
  )
    return [t("Au moins un fichier dépasse la taille autorisée.")];
  if (
    input.user &&
    input.user.storageUsedBytes +
      input.user.storageReservedBytes +
      actualBytes >
      input.config.constraints.limits.storageQuotaBytes
  )
    return [t("Le quota de stockage restant est insuffisant.")];
  const policy = input.config.constraints.upload;
  const longName = input.files.find(
    (item) => item.file.name.length > policy.maxFileNameLength,
  );
  if (longName)
    return [
      t("Le nom de « {name} » dépasse {maxFileNameLength} caractères.", { name: longName.file.name, maxFileNameLength: policy.maxFileNameLength }),
    ];
  const pathForbidden = input.files.find(
    (item) =>
      !policy.allowRelativePaths && item.relativePath !== item.file.name,
  );
  if (pathForbidden)
    return [t("Les arborescences de dossiers ne sont pas autorisées.")];
  const deepPath = input.files.find(
    (item) =>
      item.relativePath.replaceAll("\\", "/").split("/").length >
      policy.maxRelativePathDepth,
  );
  if (deepPath)
    return [
      t("L’arborescence dépasse la profondeur autorisée ({maxRelativePathDepth}).", { maxRelativePathDepth: policy.maxRelativePathDepth }),
    ];
  const invalidExtension = input.files.find(
    (item) =>
      !extensionAllowed(
        item.file.name,
        policy.allowedExtensions,
        policy.blockedExtensions,
      ),
  );
  if (invalidExtension)
    return [
      t("Le type de fichier « {name} » n’est pas autorisé.", { name: invalidExtension.file.name }),
    ];
  const invalidMime = input.files.find(
    (item) =>
      !mimeAllowed(
        item.file.type || "application/octet-stream",
        policy.allowedMimeTypes,
        policy.blockedMimeTypes,
      ),
  );
  if (invalidMime)
    return [t("Le format de « {name} » n’est pas autorisé.", { name: invalidMime.file.name })];
  if (input.zip && !input.config.capabilities.createZip.allowed)
    return [t("La création de ZIP est désactivée.")];
  if (input.zip && input.files.length > policy.maxZipSourceFiles)
    return [
      t("Une archive ZIP est limitée à {maxZipSourceFiles} fichiers.", { maxZipSourceFiles: policy.maxZipSourceFiles }),
    ];
  if (input.encryption && !input.config.capabilities.useEncryption.allowed)
    return [t("Le chiffrement est désactivé pour ce compte.")];
  if (
    input.integrity === "none" &&
    !input.config.capabilities.disableIntegrity.allowed
  )
    return [t("Un contrôle d’intégrité est obligatoire.")];
  return [];
}

function capabilityMessage(code?: string): string {
  return (
    (
      {
        MAINTENANCE_MODE: t("L’application est en maintenance."),
        FEATURE_DISABLED: t("Les dépôts sont désactivés."),
        ACTIVE_UPLOAD_LIMIT: t("Le nombre maximal d’envois actifs est atteint."),
        STORAGE_FULL: t("Le service n’a plus de place. L’administration est prévenue."),
        STORAGE_UNAVAILABLE: t("Aucun stockage ne reçoit de fichiers pour le moment."),
        STORAGE_QUOTA_EXCEEDED: t("Votre espace est plein. Supprimez un partage ou demandez plus de place."),
        INSUFFICIENT_WALLET_BALANCE: t("Votre solde est épuisé."),
        UPLOAD_FORBIDDEN: t("Votre compte ne peut pas envoyer de fichiers."),
        TRANSFERS_FORBIDDEN: t("Votre compte ne peut pas créer de lien."),
      } as Record<string, string>
    )[code ?? ""] ?? t("Cette action n’est pas disponible pour votre compte.")
  );
}

function landingPageUrl(config: InterfaceConfig): string {
  const requested = config.presentation.defaultAuthenticatedPage;
  const urls: Record<typeof requested, string> = {
    UPLOAD: "/",
    FILES: "/transferts",
    TRANSFERS: "/transferts",
    RECEIVE: "/recevoir",
    CREDITS: "/utilisation",
    ACCOUNT: "/compte",
  };
  const navigationId =
    requested === "FILES" ? "TRANSFERS" : requested === "CREDITS" ? "ACCOUNT" : requested;
  return config.presentation.navigation?.some(
    (item) => item.id === navigationId && item.visible,
  )
    ? urls[requested]
    : "/";
}
function extensionAllowed(
  name: string,
  allowed: string[],
  blocked: string[],
): boolean {
  const dot = name.lastIndexOf(".");
  const extension = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  return (
    !(allowed.length && !allowed.includes(extension)) &&
    !(extension && blocked.includes(extension))
  );
}
function mimeAllowed(
  mime: string,
  allowed: string[],
  blocked: string[],
): boolean {
  const matches = (pattern: string) =>
    pattern.endsWith("/*")
      ? mime.startsWith(pattern.slice(0, -1))
      : mime === pattern;
  return !(allowed.length && !allowed.some(matches)) && !blocked.some(matches);
}
function toIntegrityChoice(
  value: "none" | "sha256" | "crc32c",
): IntegrityChoice {
  return value === "sha256" ? "strong" : value === "crc32c" ? "fast" : "none";
}
function toUnits(micros: number, unitMicros: number): number {
  return Math.max(
    0,
    Math.round((micros / Math.max(1, unitMicros) + Number.EPSILON) * 100) / 100,
  );
}
function roundDisplayValue(value: number): number {
  return Math.max(0, Math.round((value + Number.EPSILON) * 100) / 100);
}
/** Where the bar's button leads: the settings, then the recipient once there, with the arrow on the side it really is. */
function useSettingsJump(): { id: string; label: string; up: boolean } {
  const [jump, setJump] = useState({ id: "settings", label: t("Réglages"), up: false });
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const settings = document.getElementById("settings")?.getBoundingClientRect();
      if (!settings) return;
      const delivery = document.getElementById("delivery")?.getBoundingClientRect();
      const middle = window.innerHeight / 2;
      const reached = settings.top < middle;
      const next = reached && delivery
        ? { id: "delivery", label: t("Destinataire"), up: delivery.top < 90 }
        : { id: "settings", label: t("Réglages"), up: settings.bottom < middle };
      setJump((current) => (current.id === next.id && current.up === next.up ? current : next));
    };
    const plan = () => { frame ||= requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", plan, { passive: true });
    window.addEventListener("resize", plan);
    const observer = new ResizeObserver(plan);
    observer.observe(document.body);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", plan); window.removeEventListener("resize", plan); observer.disconnect(); };
  }, []);
  return jump;
}
function focusSetting(id: string) {
  const target = document.getElementById(id);
  if (!target) return scrollToId("settings");
  target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  target.classList.remove("is-located");
  void target.offsetWidth;
  target.classList.add("is-located");
  window.setTimeout(() => target.classList.remove("is-located"), 1600);
}
/** "Many small files": at least this many, with a median size at or below the threshold. */
function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
    block: "start",
  });
}
function phaseLabel(phase: string) {
  return (
    (
      {
        preparing: t("Préparation…"),
        compressing: t("Création du ZIP…"),
        hashing: t("Vérification…"),
        encrypting: t("Chiffrement…"),
        reserving: t("Réservation…"),
        transferring: t("Téléversement…"),
        finalizing: t("Création du lien…"),
        completed: t("Partage prêt"),
        failed: t("Envoi interrompu"),
      } as Record<string, string>
    )[phase] ?? t("Préparation…")
  );
}
function formatSpeed(bytesPerSecond: number) {
  return bytesPerSecond > 0
    ? `${formatSize(bytesPerSecond)}/s`
    : "calcul de la vitesse";
}
function formatEta(seconds: number) {
  const rounded = Math.ceil(seconds);
  return rounded < 60
    ? `${rounded} s restantes`
    : `${Math.ceil(rounded / 60)} min restantes`;
}
function setFavicon(url: string) {
  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = url;
}
function createPreviewProgress(): UploadProgress {
  const speeds = [
    14, 18, 16, 24, 28, 25, 31, 36, 33, 39, 42, 38, 46, 44, 49, 52, 47, 55,
  ].map((value, index) => ({
    timestamp: Date.now() - (17 - index) * 1000,
    transferredBytes: index * 128 * 1024 ** 2,
    bytesPerSecond: value * 1024 ** 2,
  }));
  return {
    phase: "transferring",
    progressPercent: 58,
    transferredBytes: 2.47 * 1024 ** 3,
    totalBytes: 4.26 * 1024 ** 3,
    instantaneousBytesPerSecond: 55 * 1024 ** 2,
    averageBytesPerSecond: 36 * 1024 ** 2,
    maximumBytesPerSecond: 55 * 1024 ** 2,
    estimatedRemainingSeconds: 34,
    elapsedSeconds: 71,
    samples: speeds,
    fileName: "teaser.mov",
    fileIndex: 5,
    fileCount: 8,
  };
}

function ResumeBanner(props: { pending: PendingSend; filesMatch: boolean; onPick(): void; onResume(): void; onDismiss(): void }) {
  const total = props.pending.files.reduce((sum, file) => sum + file.size, 0);
  const names = props.pending.files.slice(0, 3).map((file) => file.name).join(", ");
  const more = props.pending.files.length - 3;
  return (
    <aside className="resume-banner" role="status">
      <span className="resume-banner-icon"><Icon name="refresh" /></span>
      <div>
        <b>{t("Envoi interrompu")}</b>
        <small>
          {more > 0 ? tn(more, "{total} — {names} et {more} autre || {total} — {names} et {more} autres", { total: formatSize(total), names, more }) : `${formatSize(total)} — ${names}`}
        </small>
        <small>
          {props.filesMatch
            ? t("Fichiers retrouvés : la reprise repart des parties déjà envoyées.")
            : props.pending.settings.encrypted || props.pending.settings.zip
              ? t("Ajoutez à nouveau les mêmes fichiers pour relancer l’envoi.")
              : t("Ajoutez à nouveau les mêmes fichiers : les parties déjà envoyées seront reprises.")}
        </small>
      </div>
      <span className="resume-banner-actions">
        {props.filesMatch ? (
          <button className="primary" data-cursor="send" onClick={props.onResume} type="button">{t("Reprendre")}</button>
        ) : (
          <button className="secondary" data-cursor="add" onClick={props.onPick} type="button">{t("Choisir les fichiers")}</button>
        )}
        <button aria-label={t("Ignorer l’envoi interrompu")} className="resume-banner-close" data-cursor-label={t("Ignorer")} onClick={props.onDismiss} type="button"><Icon name="close" /></button>
      </span>
    </aside>
  );
}
