/**
 * Asynchronous in-process background job queue and periodic maintenance scheduler.
 * Keeps HTTP requests (clock-in/out, approvals, receipts) fast by offloading Supabase
 * Storage uploads/deletes and running end-of-month face token & session sweeps off the
 * critical request path with automatic exponential-backoff retries.
 */

export interface BackgroundJob {
  id: string;
  kind: "photo-offload" | "photo-delete" | "maintenance-sweep";
  label: string;
  attempts: number;
  maxAttempts: number;
  run: () => Promise<void>;
}

export interface MaintenanceSummary {
  purgedFaceTokens: number;
  prunedSessions: number;
  deletedStorageObjects: number;
  ranAt: string;
}

const MAX_CONCURRENCY = 2;
const queue: BackgroundJob[] = [];
let activeCount = 0;
let seq = 0;
let completedCount = 0;
let failedCount = 0;
let totalOffloadedPhotos = 0;
let totalDeletedStorageObjects = 0;
let totalPurgedFaceTokens = 0;
let totalPrunedSessions = 0;
let lastSweep: MaintenanceSummary | null = null;
let schedulerStarted = false;
let maintenanceHandler: (() => Promise<MaintenanceSummary>) | null = null;
let sweepInFlight: Promise<MaintenanceSummary> | null = null;

function drain() {
  while (activeCount < MAX_CONCURRENCY && queue.length > 0) {
    const job = queue.shift()!;
    activeCount++;
    job
      .run()
      .then(() => {
        completedCount++;
      })
      .catch((err) => {
        job.attempts++;
        if (job.attempts < job.maxAttempts) {
          const delayMs = Math.min(30_000, 1000 * 2 ** (job.attempts - 1));
          const timer = setTimeout(() => {
            queue.push(job);
            drain();
          }, delayMs);
          timer.unref?.();
        } else {
          failedCount++;
          console.warn(
            `[ARC-TRACK Jobs] Job ${job.kind} (${job.label}) failed after ${job.attempts} attempts:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      })
      .finally(() => {
        activeCount--;
        drain();
      });
  }
}

export function enqueueBackgroundJob(
  kind: BackgroundJob["kind"],
  label: string,
  run: () => Promise<void>,
  maxAttempts = 3,
): void {
  queue.push({
    id: `job-${++seq}`,
    kind,
    label,
    attempts: 0,
    maxAttempts,
    run,
  });
  drain();
}

export function recordOffloadedPhoto(): void {
  totalOffloadedPhotos++;
}

export function recordDeletedStorageObjects(count: number): void {
  totalDeletedStorageObjects += Math.max(0, count);
}

export function registerMaintenanceHandler(handler: () => Promise<MaintenanceSummary>): void {
  maintenanceHandler = handler;
}

export async function runMaintenanceSweepNow(): Promise<MaintenanceSummary> {
  if (!maintenanceHandler) {
    return { purgedFaceTokens: 0, prunedSessions: 0, deletedStorageObjects: 0, ranAt: new Date().toISOString() };
  }
  if (sweepInFlight) return sweepInFlight;
  sweepInFlight = maintenanceHandler()
    .then((summary) => {
      lastSweep = summary;
      totalPurgedFaceTokens += summary.purgedFaceTokens;
      totalPrunedSessions += summary.prunedSessions;
      totalDeletedStorageObjects += summary.deletedStorageObjects;
      return summary;
    })
    .finally(() => {
      sweepInFlight = null;
    });
  return sweepInFlight;
}

/** Starts the periodic background sweep (10s after boot, then every hour) without blocking shutdown. */
export function startBackgroundScheduler(intervalMs = 60 * 60 * 1000): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const bootTimer = setTimeout(() => {
    enqueueBackgroundJob("maintenance-sweep", "boot-sweep", async () => {
      const res = await runMaintenanceSweepNow();
      if (res.purgedFaceTokens > 0 || res.prunedSessions > 0) {
        console.log(
          `[ARC-TRACK Maintenance] Boot sweep purged ${res.purgedFaceTokens} expired face tokens and ${res.prunedSessions} expired sessions.`,
        );
      }
    }, 2);
  }, 10_000);
  bootTimer.unref?.();

  const periodic = setInterval(() => {
    enqueueBackgroundJob("maintenance-sweep", "hourly-sweep", async () => {
      const res = await runMaintenanceSweepNow();
      if (res.purgedFaceTokens > 0 || res.prunedSessions > 0) {
        console.log(
          `[ARC-TRACK Maintenance] Hourly sweep purged ${res.purgedFaceTokens} expired face tokens and ${res.prunedSessions} expired sessions.`,
        );
      }
    }, 2);
  }, intervalMs);
  periodic.unref?.();
}

export function getJobStats() {
  return {
    queued: queue.length,
    running: activeCount,
    completed: completedCount,
    failed: failedCount,
    totalOffloadedPhotos,
    totalDeletedStorageObjects,
    totalPurgedFaceTokens,
    totalPrunedSessions,
    lastSweep,
  };
}
