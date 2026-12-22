import { intlLocale, t, tn } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { runMaintenance } from "../control-api";
import { friendlyApiError } from "../upload-api";
import { Icon } from "../components/icon";
import { GooeyBrandMark } from "./gooey";
import { beginBrandBusy } from "./brand-motion";

/** Shape returned by POST /v2/admin/maintenance/run. */
interface MaintenanceResult {
  expiredSessions?: number;
  expiredUploads?: number;
  expiredLinks?: number;
  releasedClaims?: number;
  purgedAuditEvents?: number;
  recoveredNotifications?: number;
  forgottenTransferDetails?: number;
  purgedTransferHistory?: number;
  purged?: { receivedFilesRemoved: number; linksRemoved: number; technicalRecordsRemoved: number; failedSteps: string[] };
  profileAutomations?: { evaluated?: number; executed?: number; failed?: number };
  orphanCleanup?: { enabled?: boolean; orphanTransfersRemoved?: number; brokenTransfersRevoked?: number; orphanFilesRemoved?: number; orphanObjectsRemoved?: number };
}

/** What the run goes through, in server order. Counts come from the server's answer. */
const STEPS: Array<{ id: string; label: string; count(result: MaintenanceResult): number | null }> = [
  { id: "sessions", label: t("Sessions expirées fermées"), count: (r) => r.expiredSessions ?? 0 },
  { id: "uploads", label: t("Envois abandonnés annulés"), count: (r) => r.expiredUploads ?? 0 },
  { id: "expired", label: t("Liens expirés et fichiers supprimés"), count: (r) => r.expiredLinks ?? 0 },
  { id: "claims", label: t("Réservations libérées"), count: (r) => r.releasedClaims ?? 0 },
  { id: "notifications", label: t("Notifications relancées"), count: (r) => r.recoveredNotifications ?? 0 },
  { id: "history", label: t("Historique allégé"), count: (r) => (r.forgottenTransferDetails ?? 0) + (r.purgedTransferHistory ?? 0) + (r.purgedAuditEvents ?? 0) },
  { id: "received", label: t("Fichiers reçus arrivés à terme"), count: (r) => r.purged?.receivedFilesRemoved ?? 0 },
  { id: "links", label: t("Liens de réception terminés retirés"), count: (r) => r.purged?.linksRemoved ?? 0 },
  { id: "technical", label: t("Données techniques périmées"), count: (r) => r.purged?.technicalRecordsRemoved ?? 0 },
  {
    id: "orphans",
    label: t("Orphelins réparés (stockage)"),
    count: (r) => (r.orphanCleanup?.enabled === false ? null : (r.orphanCleanup?.orphanTransfersRemoved ?? 0) + (r.orphanCleanup?.brokenTransfersRevoked ?? 0) + (r.orphanCleanup?.orphanFilesRemoved ?? 0) + (r.orphanCleanup?.orphanObjectsRemoved ?? 0)),
  },
  { id: "automations", label: t("Règles d’automatisation exécutées"), count: (r) => r.profileAutomations?.executed ?? 0 },
];

type RunState =
  | { phase: "idle" }
  | { phase: "running"; startedAt: number }
  | { phase: "done"; result: MaintenanceResult; durationMs: number }
  | { phase: "error"; message: string };

/**
 * Maintenance button with a visible state: while it runs, the logo works and a timer counts;
 * at the end, each step shows what it cleaned. The panel stays until it is closed.
 */
export function MaintenanceRunner(props: { onDone?(): void }) {
  const [state, setState] = useState<RunState>({ phase: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const release = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (state.phase !== "running") return;
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [state.phase]);
  useEffect(() => () => release.current?.(), []);

  const start = async () => {
    const startedAt = Date.now();
    setNow(startedAt);
    setState({ phase: "running", startedAt });
    release.current = beginBrandBusy();
    try {
      // A floor of half a second keeps the running state readable when the run is instant.
      const [result] = await Promise.all([runMaintenance() as Promise<MaintenanceResult>, new Promise((resolve) => window.setTimeout(resolve, 500))]);
      setState({ phase: "done", result, durationMs: Date.now() - startedAt });
      props.onDone?.();
    } catch (caught) {
      setState({ phase: "error", message: friendlyApiError(caught) });
    } finally {
      release.current?.();
      release.current = null;
    }
  };

  const running = state.phase === "running";
  const total = state.phase === "done" ? STEPS.reduce((sum, step) => sum + (step.count(state.result) ?? 0), 0) : 0;

  return (
    <div className="maintenance-runner">
      <button
        aria-busy={running}
        className={`ds-button secondary${running ? " is-running" : ""}`}
        data-cursor="open"
        data-cursor-label={running ? t("En cours") : t("Nettoyer maintenant")}
        disabled={running}
        onClick={() => void start()}
        type="button"
      >
        {running ? <GooeyBrandMark size={12} /> : <Icon name="refresh" />}
        {running ? t("Maintenance en cours · {value} s", { value: Math.max(0, Math.floor((now - state.startedAt) / 1000)) }) : t("Lancer la maintenance")}
      </button>
      {state.phase !== "idle" && (
        <section aria-live="polite" className={`maintenance-panel is-${state.phase}`}>
          <header>
            <b>
              {state.phase === "running" && t("Nettoyage en cours…")}
              {state.phase === "done" && (total === 0 ? t("Tout était déjà propre") : tn(total, "{total} élément traité || {total} éléments traités", { total: total.toLocaleString(intlLocale()) }))}
              {state.phase === "error" && t("La maintenance a échoué")}
            </b>
            {state.phase === "done" && <small>{t("en {durationMs} s", { durationMs: (state.durationMs / 1000).toLocaleString(intlLocale(), { maximumFractionDigits: 1 }) })}</small>}
            {state.phase !== "running" && (
              <button aria-label={t("Fermer")} className="maintenance-close" onClick={() => setState({ phase: "idle" })} type="button"><Icon name="close" /></button>
            )}
          </header>
          {state.phase === "error" ? (
            <p className="maintenance-error">{state.message}</p>
          ) : (
            <ul>
              {STEPS.map((step) => {
                const count = state.phase === "done" ? step.count(state.result) : undefined;
                return (
                  <li className={count === undefined ? "is-pending" : count === null ? "is-off" : count > 0 ? "is-hit" : "is-clean"} key={step.id}>
                    <i aria-hidden="true">{count === undefined ? <span className="maintenance-dot" /> : count === null ? "–" : <Icon name="check" />}</i>
                    <span>{step.label}</span>
                    <em>{count === undefined ? "" : count === null ? t("désactivé") : count.toLocaleString(intlLocale())}</em>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
