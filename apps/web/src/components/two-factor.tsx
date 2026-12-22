import { rich, t } from "../i18n";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { FieldGroup, TextField } from "../control-fields";
import { CopyButton } from "../design/copy-button";
import { confirmTwoFactor, disableTwoFactor, friendlyApiError, startTwoFactor } from "../upload-api";

/** Turns the second step of the password sign-in on or off. */
export function TwoFactorSettings(props: { enabled: boolean; onToast(message: string): void }) {
  const [enabled, setEnabled] = useState(props.enabled);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); setCode(""); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); } };
  const field = <TextField autoComplete="one-time-code" label={enabled ? t("Code actuel, ou code de secours") : t("Code affiché par l’application")} onChange={(event) => setCode(event.target.value)} value={code} />;
  return <FieldGroup title={t("Double authentification")} description={enabled ? t("Active : votre mot de passe ne suffit plus, un code de votre téléphone est demandé.") : t("Un code de votre téléphone s’ajoute au mot de passe. Un mot de passe volé ne suffit plus.")}>
    {codes.length > 0 ? <div className="recovery-key span-2" role="status">
      <b>{t("Vos codes de secours")}</b>
      <p>{t("Chacun remplace une fois le téléphone perdu. Gardez-les ailleurs : ils ne seront plus affichés.")}</p>
      <code>{codes.join("\n")}</code>
      <span><CopyButton label={t("Copier")} value={codes.join("\n")} /><button className="ds-button primary" onClick={() => setCodes([])} type="button">{t("Je les ai notés")}</button></span>
    </div> : enabled ? <>{field}<div className="field-action"><button className="ds-button secondary" disabled={busy || !code} onClick={() => void run(async () => { await disableTwoFactor(code); setEnabled(false); props.onToast(t("Double authentification désactivée.")); })} type="button">{t("Désactiver")}</button></div></>
      : setup ? <div className="two-factor-setup span-2">
        <QRCodeSVG bgColor="#fff" fgColor="#151917" includeMargin size={168} value={setup.uri} />
        <div><p>{rich(t("Scannez ce code avec votre application d’authentification, ou saisissez cette clé : <0>{secret}</0>", { secret: setup.secret }), [(text) => <code>{text}</code>])}</p>{field}
          <button className="ds-button primary" disabled={busy || code.replace(/\s/gu, "").length !== 6} onClick={() => void run(async () => { setCodes((await confirmTwoFactor(code)).recoveryCodes); setSetup(null); setEnabled(true); })} type="button">{t("Activer")}</button></div>
      </div> : <div className="field-action"><button className="ds-button secondary" disabled={busy} onClick={() => void run(async () => setSetup(await startTwoFactor()))} type="button">{t("Configurer")}</button></div>}
  </FieldGroup>;
}
