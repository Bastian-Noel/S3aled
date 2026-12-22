import { intlLocale, t, tn } from "./i18n";
import { GooeyBrandMark } from "./design/gooey";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { completeSetup, loadStorages, saveAdminSection, saveStorageConnector, testAdminStorage, type AdminState, type StoragesOverview } from "./control-api";
import { ControlNotice, ControlScene } from "./control-shell";
import { FieldGroup, SelectField, SizeField, TextField, ToggleField } from "./control-fields";
import { Icon } from "./components/icon";
import { adminConfigSpecs } from "./admin-config-catalog";
import { StorageFields, useStorageForm } from "./admin-storage-form";
import { newStorageId, orderedStorages, summaryOf } from "./admin-storages";
import { EmailAdmin } from "./admin-email";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";

const STEPS = [
  { id: "account", label: t("Compte") },
  { id: "storage", label: t("Stockage") },
  { id: "identity", label: t("Nom et devise") },
  { id: "email", label: t("E-mail") },
  { id: "limits", label: t("Limites") },
  { id: "summary", label: t("Résumé") },
] as const;
export type SetupStep = (typeof STEPS)[number]["id"];

/** Frame of the whole installation: brand, then where one is among the steps. */
export function SetupShell(props: { appName: string; step: SetupStep; children: ReactNode }) {
  const current = STEPS.findIndex((step) => step.id === props.step);
  return (
    <>
      <ControlScene />
      <main className="setup-page">
        <header>
          <a className="brand" href="/">
            <GooeyBrandMark />
            <span>{props.appName}</span>
          </a>
          <ol aria-label={t("Étapes de l’installation")} className="setup-steps">
            {STEPS.map((step, index) => (
              <li aria-current={index === current ? "step" : undefined} className={index < current ? "is-done" : ""} key={step.id}>
                <i aria-hidden="true">{index < current ? <Icon name="check" /> : index + 1}</i>
                <span>{step.label}</span>
              </li>
            ))}
          </ol>
        </header>
        {props.children}
      </main>
    </>
  );
}

interface StepProps {
  state: AdminState;
  onState(state: AdminState): void;
  onToast(message: string): void;
  onNext(): void;
}

/** Follows the creation of the first account. Every step saves for real, so it can be closed and resumed at any time. */
export function SetupAssistant(props: Omit<StepProps, "onNext"> & { onDone(): void }) {
  const [step, setStep] = useState<SetupStep>("storage");
  const go = (id: SetupStep) => { setStep(id); window.scrollTo({ top: 0 }); };
  const shared = { state: props.state, onState: props.onState, onToast: props.onToast };
  return (
    <SetupShell appName={props.state.settings!.branding.appName} step={step}>
      <div className="setup-panel" key={step}>
        {step === "storage" && <StorageStep {...shared} onNext={() => go("identity")} />}
        {step === "identity" && <IdentityStep {...shared} onBack={() => go("storage")} onNext={() => go("email")} />}
        {step === "email" && <EmailStep {...shared} onBack={() => go("identity")} onNext={() => go("limits")} />}
        {step === "limits" && <LimitsStep {...shared} onBack={() => go("email")} onNext={() => go("summary")} />}
        {step === "summary" && <SummaryStep onBack={() => go("limits")} onDone={props.onDone} onEdit={go} state={props.state} />}
      </div>
    </SetupShell>
  );
}

const Title = (props: { title: string; children: ReactNode }) => <div className="setup-title"><h1>{props.title}</h1><p>{props.children}</p></div>;

function StepActions(props: { busy: boolean; error?: string | null; label: string; disabled?: boolean; onBack?: () => void; onSkip?: () => void; onNext(): void }) {
  return (
    <footer className="setup-actions">
      {props.error && <ControlNotice tone="danger" title={t("Étape non enregistrée")}>{props.error}</ControlNotice>}
      {props.onBack && <button className="ds-button secondary" disabled={props.busy} onClick={props.onBack} type="button"><Icon name="arrow-left" />{t("Retour")}</button>}
      <i aria-hidden="true" />
      {props.onSkip && <button className="ds-button secondary" disabled={props.busy} onClick={props.onSkip} type="button">{t("Passer")}</button>}
      <button className="ds-button primary" disabled={props.busy || props.disabled} onClick={props.onNext} type="button">{props.busy ? t("Un instant…") : props.label}</button>
    </footer>
  );
}

/** Runs one save, keeps its error on screen, and moves on only when it worked. */
function useSaving() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await task(); } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

/** One storage is required before going on: S3 or the server disk, with the form of the administration. */
function StorageStep(props: StepProps) {
  const [overview, setOverview] = useState<StoragesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadStorages().then(setOverview).catch((caught) => setError(friendlyApiError(caught))); }, []);
  if (error) return <ControlNotice tone="danger" title={t("Stockages illisibles")}>{error}</ControlNotice>;
  return overview && <FirstStorage {...props} initial={overview} />;
}

function FirstStorage(props: StepProps & { initial: StoragesOverview }) {
  const [overview, setOverview] = useState(props.initial);
  const current = orderedStorages(overview)[0];
  const form = useStorageForm(current);
  const { busy, error, run } = useSaving();
  const [unknownFiles, setUnknownFiles] = useState(0);
  const [accepted, setAccepted] = useState(false);
  const changed = form.dirty || !current?.connected;
  const submit = () => run(async () => {
    const id = current?.id ?? newStorageId(form.input.label, []);
    if (changed) {
      const next = await saveStorageConnector(id, form.input);
      setOverview(next);
      form.setDraft((draft) => ({ ...draft, accessKeyId: "", secretAccessKey: "" }));
      props.onState({ ...props.state, storage: summaryOf(next) });
    }
    const result = await testAdminStorage(id);
    if (result.unknownFiles > 0 && !(accepted && !changed)) { setUnknownFiles(result.unknownFiles); setAccepted(false); return; }
    props.onToast(t("Stockage connecté en {latencyMs} ms.", { latencyMs: result.latencyMs }));
    props.onNext();
  });
  return (
    <>
      <Title title={t("Où ranger les fichiers ?")}>{t("Choisissez un premier stockage, vous pourrez en ajouter d’autres. La connexion est testée avant de continuer.")}</Title>
      <StorageFields form={form} initial={current} locations={overview.locations} />
      {unknownFiles > 0 && !changed && (
        <ControlNotice tone="danger" title={t("Ce stockage contient déjà des fichiers S3aled")}>
          {tn(unknownFiles, "{unknownFiles} fichier vient d’une autre installation. Celle-ci ne les connaît pas : son nettoyage automatique les supprimera. Utilisez un stockage vide, ou restaurez d’abord une sauvegarde. || {unknownFiles} fichiers viennent d’une autre installation. Celle-ci ne les connaît pas : son nettoyage automatique les supprimera. Utilisez un stockage vide, ou restaurez d’abord une sauvegarde.", { unknownFiles: unknownFiles.toLocaleString(intlLocale()) })}
          <ToggleField checked={accepted} description={t("Leur suppression est définitive.")} label={t("Continuer et perdre ces fichiers")} onChange={setAccepted} />
        </ControlNotice>
      )}
      <StepActions busy={busy} disabled={!form.complete || (unknownFiles > 0 && !changed && !accepted)} error={error} label={t("Tester et continuer")} onNext={() => void submit()} />
    </>
  );
}

const CURRENCIES = (adminConfigSpecs.credits?.groups ?? []).flatMap((group) => group.fields).find((field) => field.path === "currency")?.options ?? [];

function IdentityStep(props: StepProps & { onBack(): void }) {
  const settings = props.state.settings!;
  const [name, setName] = useState(settings.branding.appName);
  const [currency, setCurrency] = useState(settings.creditCatalog.currency);
  const { busy, error, run } = useSaving();
  const submit = () => run(async () => {
    let next = settings;
    if (name.trim() !== settings.branding.appName) next = await saveAdminSection("branding", { ...settings.branding, appName: name.trim() });
    if (currency !== settings.creditCatalog.currency) next = await saveAdminSection("credits", { ...settings.creditCatalog, currency });
    props.onState({ ...props.state, settings: next });
    document.title = next.branding.appName;
    props.onNext();
  });
  return (
    <>
      <Title title={t("Comment s’appelle votre service ?")}>{t("Le nom apparaît sur le site, dans les liens partagés et dans les e-mails.")}</Title>
      <FieldGroup title={t("Nom et devise")} description={t("Le logo, les couleurs et les prix se règlent ensuite dans l’administration.")}>
        <TextField autoFocus label={t("Nom de l’application")} maxLength={80} onChange={(event) => setName(event.target.value)} value={name} />
        <SelectField hint={t("La devise des prix. En changer plus tard ne convertit pas les prix déjà saisis.")} label={t("Devise")} onChange={(event) => setCurrency(event.target.value)} value={currency}>
          {CURRENCIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </SelectField>
      </FieldGroup>
      <StepActions busy={busy} disabled={!name.trim()} error={error} label={t("Continuer")} onBack={props.onBack} onNext={() => void submit()} onSkip={props.onNext} />
    </>
  );
}

function EmailStep(props: StepProps & { onBack(): void }) {
  const [dirty, setDirty] = useState(false);
  const onDirty = useCallback((value: boolean) => setDirty(value), []);
  return (
    <>
      <Title title={t("Envoyer des e-mails ?")}>{t("Ils servent aux mots de passe oubliés, aux alertes et à l’envoi des liens. L’application fonctionne aussi sans.")}</Title>
      <EmailAdmin embedded onDirty={onDirty} onState={props.onState} onToast={props.onToast} state={props.state} />
      {dirty && <p className="setup-hint">{t("Enregistrez la connexion pour continuer, ou passez cette étape.")}</p>}
      <StepActions busy={false} disabled={dirty} label={t("Continuer")} onBack={props.onBack} onNext={props.onNext} {...(dirty ? { onSkip: props.onNext } : {})} />
    </>
  );
}

function LimitsStep(props: StepProps & { onBack(): void }) {
  const settings = props.state.settings!;
  const limits = settings.defaultTransferLimits;
  const [quota, setQuota] = useState<number | null>(limits.storageQuotaBytes);
  const [transfer, setTransfer] = useState<number | null>(limits.maxTransferBytes);
  const [days, setDays] = useState(String(limits.maxShareExpiryDays));
  const { busy, error, run } = useSaving();
  // The duration proposed on the send page cannot exceed the maximum.
  const minimumDays = settings.defaultPreferences.transferDefaults.expiryDays;
  const valid = Boolean(quota && transfer) && Number.isInteger(Number(days)) && Number(days) >= minimumDays;
  const submit = () => run(async () => {
    const next = await saveAdminSection("default-limits", {
      ...limits,
      storageQuotaBytes: quota!,
      maxTransferBytes: transfer!,
      maxFileSizeBytes: Math.min(limits.maxFileSizeBytes, transfer!),
      maxShareExpiryDays: Number(days),
    });
    props.onState({ ...props.state, settings: next });
    props.onNext();
  });
  return (
    <>
      <Title title={t("Jusqu’où peut aller un compte ?")}>{t("Ces limites valent pour tous. Chaque profil, puis chaque compte, peut ensuite avoir les siennes.")}</Title>
      <FieldGroup title={t("Limites de départ")}>
        <SizeField hint={t("Place totale occupée par les partages d’un compte.")} label={t("Espace par compte")} min={1024 ** 2} onChange={setQuota} value={quota} />
        <SizeField hint={t("Tous les fichiers d’un même envoi.")} label={t("Taille d’un envoi")} min={1024 ** 2} onChange={setTransfer} value={transfer} />
        <TextField hint={t("Au moins {minimumDays} jours : c’est la durée proposée à l’envoi.", { minimumDays })} label={t("Durée maximale d’un partage")} min={minimumDays} onChange={(event) => setDays(event.target.value)} type="number" unit={t("jours")} value={days} />
      </FieldGroup>
      <StepActions busy={busy} disabled={!valid} error={error} label={t("Continuer")} onBack={props.onBack} onNext={() => void submit()} onSkip={props.onNext} />
    </>
  );
}

function SummaryStep(props: { state: AdminState; onBack(): void; onDone(): void; onEdit(step: SetupStep): void }) {
  const { busy, error, run } = useSaving();
  const settings = props.state.settings!;
  const { storage, user } = props.state;
  const limits = settings.defaultTransferLimits;
  const lines: Array<{ label: string; value: string; step?: SetupStep }> = [
    { label: t("Compte"), value: `${user.displayName} (${user.username})` },
    { label: t("Stockage"), value: storage?.label ?? t("Non connecté"), step: "storage" },
    { label: t("Nom et devise"), value: `${settings.branding.appName}, ${settings.creditCatalog.currency}`, step: "identity" },
    { label: t("E-mail"), value: settings.smtp.enabled ? t("Activé, via {host}", { host: settings.smtp.host }) : t("Aucun e-mail envoyé"), step: "email" },
    { label: t("Limites"), value: t("{storageQuotaBytes} par compte, {maxTransferBytes} par envoi, {maxShareExpiryDays} jours", { storageQuotaBytes: formatSize(limits.storageQuotaBytes), maxTransferBytes: formatSize(limits.maxTransferBytes), maxShareExpiryDays: limits.maxShareExpiryDays }), step: "limits" },
  ];
  return (
    <>
      <Title title={t("Tout est prêt.")}>{t("Chaque réglage reste modifiable dans l’administration.")}</Title>
      <dl className="setup-summary paper">
        {lines.map((line) => (
          <div key={line.label}>
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
            {line.step && <button aria-label={t("Modifier : {label}", { label: line.label })} className="ds-icon-button" onClick={() => props.onEdit(line.step!)} type="button"><Icon name="pencil" /></button>}
          </div>
        ))}
      </dl>
      <StepActions busy={busy} error={error} label={t("Ouvrir l’administration")} onBack={props.onBack} onNext={() => void run(async () => { await completeSetup(); props.onDone(); })} />
    </>
  );
}
