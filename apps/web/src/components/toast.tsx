import { t } from "../i18n";
import { Icon } from "./icon";

/** Short message at the bottom of the page, with an optional action (undo). */
export function Toast({ message, action }: { message: string; action?: { label: string; onClick(): void } }) {
  return (
    <div aria-live="polite" className={`toast paper show ${action ? "has-action" : ""}`} role="status">
      <span className="toast-icon"><Icon name={action ? "trash" : "check"} /></span>
      <p>{message}</p>
      {action && (
        <button data-cursor="select" data-cursor-icon="↻" data-cursor-label={t("Remettre")} onClick={action.onClick} type="button">
          <Icon name="refresh" /> {action.label}
        </button>
      )}
      {action && <i aria-hidden="true" className="toast-timer" />}
    </div>
  );
}
