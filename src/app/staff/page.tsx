"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  HardDrive,
  RefreshCw,
} from "lucide-react";
import {
  buildSharePath,
  exportSessionsCsv,
  exportSessionsJson,
  flushSyncQueue,
  getStorageHealth,
  loadAllSessionRecords,
  loadSyncMeta,
  loadSyncQueue,
  requestPersistentStorage,
  type SessionRecord,
  type StorageHealth,
  type SyncMeta,
} from "@/lib/sessions";

type RemoteStatus = {
  configured: boolean;
  backend: string;
  count: number;
};

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "Unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTotalSeconds(ms: number[]): string {
  const total = ms.reduce((sum, value) => sum + value, 0);
  return `${(total / 1000).toFixed(1)}s`;
}

export default function StaffPage() {
  const [records, setRecords] = useState<SessionRecord[]>([]);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [syncMeta, setSyncMeta] = useState<SyncMeta>({ lastSyncedAt: null, lastError: null });
  const [storageHealth, setStorageHealth] = useState<StorageHealth>({
    supported: false,
    persisted: false,
    usageBytes: null,
    quotaBytes: null,
  });
  const [remoteStatus, setRemoteStatus] = useState<RemoteStatus | null>(null);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState("");

  const refreshLocal = useCallback(() => {
    setRecords(loadAllSessionRecords().sort((a, b) => b.t - a.t));
    setPendingIds(loadSyncQueue());
    setSyncMeta(loadSyncMeta());
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  }, []);

  const refreshRemoteStatus = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    try {
      const response = await fetch("/api/sessions", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as Partial<RemoteStatus>;
      setRemoteStatus({
        configured: Boolean(data.configured),
        backend: typeof data.backend === "string" ? data.backend : "unknown",
        count: typeof data.count === "number" ? data.count : 0,
      });
    } catch {
      // Offline or endpoint unreachable; local data remains available.
    }
  }, []);

  const refreshStorage = useCallback(async () => {
    setStorageHealth(await getStorageHealth());
  }, []);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const [health] = await Promise.all([getStorageHealth(), refreshRemoteStatus()]);
      if (!active) return;
      refreshLocal();
      setStorageHealth(health);
    };
    void hydrate();

    const handleOnline = () => {
      setOnline(true);
      void flushSyncQueue().then(() => {
        refreshLocal();
        void refreshRemoteStatus();
      });
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshLocal, refreshRemoteStatus]);

  const pendingSet = useMemo(() => new Set(pendingIds), [pendingIds]);

  const filteredRecords = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return records;
    return records.filter(
      record =>
        record.id.toLowerCase().includes(trimmed) ||
        (record.n ? record.n.toLowerCase().includes(trimmed) : false),
    );
  }, [query, records]);

  const averageScore = useMemo(() => {
    if (records.length === 0) return "—";
    const sum = records.reduce((acc, record) => acc + record.s, 0);
    return `${(sum / records.length).toFixed(1)} / 5`;
  }, [records]);

  const syncedCount = useMemo(
    () => records.filter(record => !pendingSet.has(record.id)).length,
    [records, pendingSet],
  );

  async function handleSyncNow() {
    setSyncing(true);
    setFeedback("");
    try {
      const result = await flushSyncQueue();
      refreshLocal();
      await refreshRemoteStatus();
      if (result.offline) {
        setFeedback("Device is offline. Queued sessions will retry when the connection returns.");
      } else if (result.error) {
        setFeedback(`Sync incomplete (${result.remaining} pending): ${result.error}`);
      } else if (result.synced > 0) {
        setFeedback(`Synced ${result.synced} ${result.synced === 1 ? "session" : "sessions"}.`);
      } else {
        setFeedback("All local sessions are already synced.");
      }
    } finally {
      setSyncing(false);
    }
  }

  async function handleRequestPersist() {
    const granted = await requestPersistentStorage();
    await refreshStorage();
    setFeedback(
      granted
        ? "Persistent storage granted — the browser will protect saved event logs."
        : "Browser did not grant persistent storage automatically. Use Export JSON/CSV regularly as backup.",
    );
  }

  function handleExportJson() {
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(exportSessionsJson(records), `identiko-sessions-${date}.json`, "application/json");
    setFeedback(`Exported ${records.length} ${records.length === 1 ? "session" : "sessions"} as JSON.`);
  }

  function handleExportCsv() {
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(exportSessionsCsv(records), `identiko-sessions-${date}.csv`, "text/csv;charset=utf-8");
    setFeedback(`Exported ${records.length} ${records.length === 1 ? "session" : "sessions"} as CSV.`);
  }

  return (
    <div className="site-shell">
      <header className="site-header site-header-row">
        <Link href="/" aria-label="Back to kiosk">
          <Image className="wordmark" src="/identiko.svg" alt="Identiko" width={473} height={150} priority />
        </Link>
        <Link href="/" className="staff-link-btn">
          <ArrowLeft size={18} /> Back to kiosk
        </Link>
      </header>

      <main className="subpage-main">
        <section className="staff-panel">
          <div className="staff-header">
            <div>
              <p className="game-name">Booth Operations &amp; Backup</p>
              <h1 className="playful-heading">Staff Results Export</h1>
              <p className="small-note">
                Compact session logs stored locally on this device (one key per session + index). Export at the end of each event day as backup.
              </p>
            </div>
            <div className="staff-actions">
              <button type="button" className="primary" onClick={handleExportJson}>
                <Download size={18} /> Export JSON
              </button>
              <button type="button" className="secondary-btn" onClick={handleExportCsv}>
                <Download size={18} /> Export CSV
              </button>
              <button type="button" className="secondary-btn" onClick={handleSyncNow} disabled={syncing}>
                <RefreshCw size={18} className={syncing ? "spin" : ""} /> {syncing ? "Syncing…" : "Sync now"}
              </button>
            </div>
          </div>

          {feedback && (
            <p className="staff-feedback" role="status">
              {feedback}
            </p>
          )}

          <div className="staff-stats">
            <article className="stat-card">
              <span className="stat-label">Saved locally</span>
              <strong className="stat-value">{records.length}</strong>
              <span className="small-note">Avg score: {averageScore}</span>
            </article>

            <article className="stat-card">
              <span className="stat-label">
                {online ? <Cloud size={15} className="inline-icon" /> : <CloudOff size={15} className="inline-icon" />} Sync queue
              </span>
              <strong className="stat-value">
                {syncedCount} synced · {pendingIds.length} pending
              </strong>
              <span className="small-note">
                {online ? "Online" : "Offline"}
                {remoteStatus ? ` · Backend: ${remoteStatus.backend}` : ""}
                {syncMeta.lastSyncedAt ? ` · Last: ${new Date(syncMeta.lastSyncedAt).toLocaleTimeString()}` : ""}
              </span>
            </article>

            <article className="stat-card">
              <span className="stat-label">
                <HardDrive size={15} className="inline-icon" /> Persistent storage
              </span>
              <strong className="stat-value">
                {storageHealth.persisted ? "Protected" : storageHealth.supported ? "Standard" : "Browser managed"}
              </strong>
              <span className="small-note">
                Usage: {formatBytes(storageHealth.usageBytes)}
                {storageHealth.supported && !storageHealth.persisted && (
                  <>
                    {" · "}
                    <button type="button" className="inline-link-btn" onClick={handleRequestPersist}>
                      Request protection
                    </button>
                  </>
                )}
              </span>
            </article>
          </div>

          <div className="staff-table-toolbar">
            <h2 className="review-heading">Recorded sessions ({filteredRecords.length})</h2>
            <label className="staff-search">
              <span className="sr-only">Filter by booth code or name</span>
              <input
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Search booth code or name…"
              />
            </label>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="staff-empty">
              <p>{records.length === 0 ? "No sessions recorded on this device yet." : "No sessions match your search."}</p>
            </div>
          ) : (
            <div className="staff-table-wrap">
              <table className="staff-table">
                <thead>
                  <tr>
                    <th>Booth code</th>
                    <th>Finished</th>
                    <th>Score</th>
                    <th>Time</th>
                    <th>Participant</th>
                    <th>Sync</th>
                    <th>Share link</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map(record => {
                    const isPending = pendingSet.has(record.id);
                    return (
                      <tr key={record.id}>
                        <td className="mono-cell">{record.id}</td>
                        <td>{new Date(record.t).toLocaleString()}</td>
                        <td>
                          <strong>{record.s}</strong> / {record.q.length}
                        </td>
                        <td>{formatTotalSeconds(record.ms)}</td>
                        <td>{record.n || "—"}</td>
                        <td>
                          <span className={`sync-badge ${isPending ? "pending" : "synced"}`}>
                            {isPending ? "Pending" : <><CheckCircle2 size={14} className="inline-icon" /> Synced</>}
                          </span>
                        </td>
                        <td>
                          <Link href={buildSharePath(record)} className="table-link">
                            Open <ExternalLink size={14} className="inline-icon" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
