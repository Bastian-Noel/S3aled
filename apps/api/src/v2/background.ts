import { runBackup } from "./backups.js";
import { getSettings, type V2Context } from "./core.js";
import { runMaintenance, runOrphanCleanup } from "./maintenance.js";
import { processNotificationQueue } from "./notifications.js";

export interface BackgroundJobs {
  stop(): void;
}

/**
 * Runs low-frequency maintenance jobs. The next delay is read from settings
 * after each run so an admin change does not require restarting the API. A
 * single process never overlaps a job with itself.
 */
export function startBackgroundJobs(
  context: V2Context,
  reportError: (error: unknown) => void,
): BackgroundJobs {
  let stopped = false;
  let notificationTimer: NodeJS.Timeout | undefined;
  let maintenanceTimer: NodeJS.Timeout | undefined;
  let orphanCleanupTimer: NodeJS.Timeout | undefined;
  let backupTimer: NodeJS.Timeout | undefined;

  // Hourly look, daily backup: a failure or a missed night is caught up within the hour.
  const scheduleBackup = async (): Promise<void> => {
    if (stopped) return;
    try {
      await runBackup(context);
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        backupTimer = setTimeout(() => void scheduleBackup(), 60 * 60_000);
        backupTimer.unref();
      }
    }
  };

  const scheduleNotifications = async (): Promise<void> => {
    if (stopped) return;
    try {
      const settings = await getSettings(context);
      await processNotificationQueue(context, settings.operations.notificationBatchSize);
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        notificationTimer = setTimeout(() => void scheduleNotifications(), 60_000);
        notificationTimer.unref();
      }
    }
  };

  const scheduleMaintenance = async (): Promise<void> => {
    if (stopped) return;
    let delayMs = 15 * 60_000;
    try {
      const settings = await getSettings(context);
      delayMs = settings.operations.maintenanceIntervalMinutes * 60_000;
      await runMaintenance(context);
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        maintenanceTimer = setTimeout(() => void scheduleMaintenance(), delayMs);
        maintenanceTimer.unref();
      }
    }
  };

  const scheduleOrphanCleanup = async (): Promise<void> => {
    if (stopped) return;
    let delayMs = 60 * 60_000;
    try {
      const settings = await getSettings(context);
      delayMs = settings.retention.orphanScanIntervalMinutes * 60_000;
      if (settings.retention.orphanCleanupEnabled) {
        await runOrphanCleanup(context);
      }
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        orphanCleanupTimer = setTimeout(
          () => void scheduleOrphanCleanup(),
          delayMs,
        );
        orphanCleanupTimer.unref();
      }
    }
  };

  // Delay first execution: application startup remains deterministic and fast.
  notificationTimer = setTimeout(() => void scheduleNotifications(), 60_000);
  maintenanceTimer = setTimeout(() => void scheduleMaintenance(), 60_000);
  orphanCleanupTimer = setTimeout(() => void scheduleOrphanCleanup(), 60_000);
  backupTimer = setTimeout(() => void scheduleBackup(), 60_000);
  backupTimer.unref();
  notificationTimer.unref();
  maintenanceTimer.unref();
  orphanCleanupTimer.unref();

  return {
    stop() {
      stopped = true;
      if (notificationTimer) clearTimeout(notificationTimer);
      if (maintenanceTimer) clearTimeout(maintenanceTimer);
      if (orphanCleanupTimer) clearTimeout(orphanCleanupTimer);
      if (backupTimer) clearTimeout(backupTimer);
    },
  };
}
