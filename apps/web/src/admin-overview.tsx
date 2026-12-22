import { intlLocale, t } from "./i18n";
import { type AdminState } from "./control-api";
import { MaintenanceRunner } from "./design/maintenance-runner";
import { ControlNotice, formatDate } from "./control-shell";
import { Metric, SectionTitle } from "./control-fields";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";

export function AdminOverview(props: {
  state: AdminState;
  onNavigate(id: string): void;
  onToast(message: string): void;
}) {
  const dashboard = props.state.dashboard;

  if (!dashboard)
    return (
      <ControlNotice tone="warning" title={t("Vue globale indisponible")}>
        {t("Votre rôle ne possède pas la permission DASHBOARD_VIEW.")}
      </ControlNotice>
    );

  const max = Math.max(...dashboard.daily.map((day) => day.uploadedBytes), 1);

  return (
    <div className="control-section">
      <SectionTitle
        title={t("Vue d’ensemble")}
        description={t("État calculé {generatedAt} à partir de la base opérationnelle.", { generatedAt: formatDate(dashboard.generatedAt) })}
        action={
          <div className="overview-actions">
            <span className="overview-action">
              <MaintenanceRunner />
              <button
                aria-label={t("Informations sur la maintenance")}
                className="info-button"
                data-cursor="open"
                data-cursor-icon="i"
                data-cursor-label={t("Maintenance")}
                data-tooltip={t("Exécute le nettoyage technique puis évalue les règles d’automatisation de chaque profil. Les protections anti-doublon évitent les exécutions répétées.")}
                data-tooltip-title={t("Lancer la maintenance")}
                type="button"
              >
                i
              </button>
            </span>
          </div>
        }
      />
      <div className="metric-strip">
        <Metric
          label={t("Comptes actifs")}
          value={dashboard.users.active.toLocaleString(intlLocale())}
          detail={t("{disabled} désactivés", { disabled: dashboard.users.disabled })}
        />
        <Metric
          label={t("Stockage")}
          value={formatSize(dashboard.storage.usedBytes)}
          detail={t("{fileCount} fichiers", { fileCount: dashboard.storage.fileCount.toLocaleString(intlLocale()) })}
        />
        <Metric
          label={t("Partages")}
          value={dashboard.transfers.total.toLocaleString(intlLocale())}
          detail={t("{downloads} téléchargements", { downloads: dashboard.transfers.downloads.toLocaleString(intlLocale()) })}
        />
        <Metric
          label={t("Collectes")}
          value={(
            dashboard.collection.fileRequests.total +
            dashboard.collection.guestPasses.total
          ).toLocaleString(intlLocale())}
          detail={t("{completedSubmissions} dépôts reçus", { completedSubmissions: dashboard.collection.completedSubmissions })}
        />
      </div>
      <section className="admin-chart">
        <header>
          <span>
            <h3>{t("Volume téléversé")}</h3>
            <p>{t("30 derniers jours, tous comptes confondus.")}</p>
          </span>
          <b>
            {formatSize(
              dashboard.daily.reduce((sum, day) => sum + day.uploadedBytes, 0),
            )}
          </b>
        </header>
        <div
          className="bar-chart"
          aria-label={t("Volume de téléversement quotidien")}
        >
          {dashboard.daily.map((day) => (
            <i
              key={day.date}
              style={{
                transform: `scaleY(${Math.max(0.025, day.uploadedBytes / max)})`,
              }}
              title={`${day.date}: ${formatSize(day.uploadedBytes)}`}
            />
          ))}
        </div>
      </section>
      <div className="admin-overview-grid">
        <section>
          <h3>{t("Utilisateurs les plus actifs")}</h3>
          {dashboard.topUsers.slice(0, 6).map((user, index) => (
            <button
              key={user.id}
              onClick={() => props.onNavigate("users")}
              type="button"
            >
              <i>{String(index + 1).padStart(2, "0")}</i>
              <span>
                <b>{user.displayName}</b>
                <small>@{user.username}</small>
              </span>
              <strong>{formatSize(user.storageUsedBytes)}</strong>
            </button>
          ))}
        </section>
        <section>
          <h3>{t("État du système")}</h3>
          <dl>
            <div>
              <dt>{t("Fichiers chiffrés")}</dt>
              <dd>
                {dashboard.storage.encryptedFileCount.toLocaleString(intlLocale())}
              </dd>
            </div>
            <div>
              <dt>{t("Demandes de fichiers")}</dt>
              <dd>
                {dashboard.collection.fileRequests.total.toLocaleString(
                  intlLocale(),
                )}
              </dd>
            </div>
            <div>
              <dt>{t("Liens d’envoi invité")}</dt>
              <dd>
                {dashboard.collection.guestPasses.total.toLocaleString(intlLocale())}
              </dd>
            </div>
            <div>
              <dt>{t("Recrédits")}</dt>
              <dd>
                {dashboard.credits.refundedDisplayMicros.toLocaleString(
                  intlLocale(),
                )}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
