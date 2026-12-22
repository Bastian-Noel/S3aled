import { rich, t } from "./i18n";
import { useEffect, useState } from "react";
import { loadBackups, runBackupNow, saveBackups, type BackupsOverview } from "./control-api";
import { SectionTitle, ToggleField } from "./control-fields";
import { ControlNotice, formatDate } from "./control-shell";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";

const base64 = (bytes: ArrayBuffer) => btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(""));

/** Made in the browser: the private half goes to a file on this computer and nowhere else. */
async function createBackupKey(): Promise<{ publicKey: string; file: Blob; name: string }> {
  const pair = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const pkcs8 = base64(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  const fingerprint = Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/gu)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return { publicKey: base64(spki), file: new Blob([pem], { type: "application/x-pem-file" }), name: `s3aled-cle-sauvegarde-${fingerprint}.pem` };
}

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** This server always keeps its own copies; any connected storage may receive them too. */
function BackupTargets(props: { overview: BackupsOverview; targets: string[]; busy?: boolean; onChange(targets: string[]): void }) {
  const { overview, targets } = props;
  const outside = overview.storages.some((item) => targets.includes(item.id) && !item.local);
  return <div className="backup-targets">
    <h4>{t("Où vont les copies")}</h4>
    <ul>
      <li><span><b>{t("Ce serveur")}</b><small>{rich(t("Toujours, dans <0>{directory}</0>", { directory: overview.directory }), [(text) => <code>{text}</code>])}</small></span><em>{t("Toujours")}</em></li>
      {overview.storages.map((item) => {
        const on = targets.includes(item.id);
        const state = overview.status.remotes?.[item.id];
        return <li key={item.id}>
          <span><b>{item.label}{item.principal && t(" (principal)")}</b><small className={on && state?.error ? "is-danger" : undefined}>{on && state?.error ? t("En échec : {error}. Nouvel essai dans l’heure.", { error: state.error }) : on && state?.successAt ? t("Dernière copie : {successAt}", { successAt: formatDate(state.successAt) }) : item.local ? t("Disque de ce serveur : ne protège pas d’une panne du serveur") : t("Copie chiffrée, hors de ce serveur")}</small></span>
          <ToggleField checked={on} compact description="" disabled={props.busy ?? false} label={t("Copier sur {label}", { label: item.label })} offLabel={t("Non")} onChange={(value) => props.onChange(value ? [...targets, item.id] : targets.filter((id) => id !== item.id))} onLabel={t("Copie")} />
        </li>;
      })}
    </ul>
    {!outside && <p>{t("Aucune copie hors de ce serveur : s’il est perdu, les sauvegardes le sont aussi.")}</p>}
  </div>;
}

export function BackupsAdmin(props: { onToast(message: string): void }) {
  const [overview, setOverview] = useState<BackupsOverview | null>(null);
  const [created, setCreated] = useState<Awaited<ReturnType<typeof createBackupKey>> | null>(null);
  const [stored, setStored] = useState(false);
  const [targets, setTargets] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadBackups().then((value) => { if (alive) { setOverview(value); setTargets(value.targets); } }).catch((caught) => alive && setError(friendlyApiError(caught)));
    return () => { alive = false; };
  }, []);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await task(); } catch (caught) {
      setError(friendlyApiError(caught));
      await loadBackups().then(setOverview).catch(() => undefined);
    } finally { setBusy(false); }
  };
  const newKey = () => run(async () => {
    const key = await createBackupKey();
    download(key.file, key.name);
    setStored(false);
    setCreated(key);
  });
  const activate = () => run(async () => {
    setOverview(await saveBackups({ enabled: true, targets, publicKey: created!.publicKey }));
    setCreated(null);
    setOverview(await runBackupNow());
    props.onToast(t("Sauvegardes activées"));
  });

  const status = overview?.status ?? {};
  return (
    <section className="backups">
      {error && <ControlNotice title={t("Action impossible")} tone="danger">{error}</ControlNotice>}
      {overview && !overview.supported && (
        <ControlNotice title={t("Base PostgreSQL")} tone="warning">{t("L’application sauvegarde seulement SQLite. Pour PostgreSQL, planifiez pg_dump ou les sauvegardes de votre hébergeur.")}</ControlNotice>
      )}
      {overview?.supported && !overview.configured && !created && (
        <div className="backups-card">
          <h3>{t("Créer la clé de sauvegarde")}</h3>
          <p>{t("Votre navigateur fabrique une clé et l’enregistre dans un fichier sur cet ordinateur. Le serveur n’en reçoit que la moitié qui chiffre : il ne peut pas relire ses propres sauvegardes. Sans ce fichier, personne ne pourra les ouvrir.")}</p>
          <div className="backups-actions"><button className="ds-button primary" disabled={busy} onClick={() => void newKey()} type="button"><Icon name="lock" />{busy ? t("Création…") : t("Créer la clé")}</button></div>
        </div>
      )}
      {created && (
        <div className="backups-card">
          <h3>{t("Rangez la clé en lieu sûr")}</h3>
          <p>{rich(t("Le fichier <0>{name}</0> vient d’être téléchargé. Gardez-le hors du serveur, par exemple dans un gestionnaire de mots de passe ou sur une clé USB.", { name: created.name }), [(text) => <code>{text}</code>])}</p>
          <BackupTargets onChange={setTargets} overview={overview!} targets={targets} />
          <label className="backups-confirm"><input checked={stored} onChange={(event) => setStored(event.target.checked)} type="checkbox" />{t("J’ai le fichier de clé et je l’ai rangé hors du serveur.")}</label>
          <div className="backups-actions">
            <button className="ds-button primary" disabled={busy || !stored} onClick={() => void activate()} type="button"><Icon name="check" />{busy ? t("Sauvegarde…") : t("Activer et sauvegarder")}</button>
            <button className="ds-button secondary" onClick={() => download(created.file, created.name)} type="button"><Icon name="download" />{t("Télécharger de nouveau")}</button>
            <button className="ds-button secondary" disabled={busy} onClick={() => setCreated(null)} type="button">{t("Annuler")}</button>
          </div>
        </div>
      )}
      {overview?.version && <p className="backups-version">{t("Version {version} du service. Sauvegardez avant chaque mise à jour.", { version: overview.version })}</p>}
      {overview?.configured && !created && (
        <>
          {status.error && <ControlNotice title={t("Dernière sauvegarde en échec")} tone="danger">{status.error}</ControlNotice>}
          <div className="backups-card">
            <dl className="backups-state">
              <div><dt>{t("Dernière sauvegarde réussie")}</dt><dd className={status.lastSuccessAt ? "" : "is-danger"}>{status.lastSuccessAt ? formatDate(status.lastSuccessAt) : t("Aucune")}</dd></div>
              <div><dt>{t("Copies sur le serveur")}</dt><dd>{overview.files.length} ({formatSize(overview.files.reduce((sum, file) => sum + file.sizeBytes, 0))})</dd></div>
              <div><dt>{t("Clé utilisée")}</dt><dd><code>{overview.fingerprint}</code></dd></div>
            </dl>
            <ToggleField checked={overview.enabled} description={t("Une sauvegarde par jour, tant que le serveur tourne.")} disabled={busy} label={t("Sauvegarde automatique")} onChange={(enabled) => void run(async () => setOverview(await saveBackups({ enabled, targets: overview.targets })))} />
            <BackupTargets busy={busy} onChange={(value) => void run(async () => setOverview(await saveBackups({ enabled: overview.enabled, targets: value })))} overview={overview} targets={overview.targets} />
            <div className="backups-actions">
              <button className="ds-button primary" disabled={busy} onClick={() => void run(async () => { setOverview(await runBackupNow()); props.onToast(t("Sauvegarde terminée")); })} type="button"><Icon name="download" />{busy ? t("Sauvegarde…") : t("Sauvegarder maintenant")}</button>
              <ConfirmButton confirmLabel={t("Créer une autre clé")} icon="lock" label={t("Changer de clé")} onConfirm={() => void newKey()} />
            </div>
          </div>
          <div className="backups-card">
            <h3>{t("Restaurer")}</h3>
            <p>{rich(t("Arrêtez le serveur, puis lancez <0>node scripts/restore-backup.mjs database.backup key.pem restored.sqlite</0> et remplacez la base par le fichier obtenu. Les sauvegardes sont dans <1>{directory}</1>.", { directory: overview.directory }), [(text) => <code>{text}</code>, (text) => <code>{text}</code>])}</p>
            <p>{rich(t("Gardez aussi une copie du fichier <0>.env</0> : il contient les secrets nécessaires à la base restaurée. Les fichiers envoyés par vos utilisateurs ne sont pas dans ces sauvegardes."), [(text) => <code>{text}</code>])}</p>
            <p>{t("Les fichiers envoyés après la sauvegarde sont inconnus de la base restaurée : le nettoyage des orphelins les supprimera du stockage. Pour les garder, désactivez-le dans Nettoyage dès le redémarrage ; son premier passage a lieu après une minute.")}</p>
          </div>
        </>
      )}
    </section>
  );
}
