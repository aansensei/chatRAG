import { AlertCircle, CheckCircle, FolderOpen, Loader, Plus, RefreshCw, Upload, X } from "lucide-react";
import { type Collection, type Toast, type UploadJob } from "../types";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { useEffect, useRef, useState } from "react";

// A picked folder can contain files directly at its root AND/OR nested in subfolders
// (e.g. AanJSC_Documents/Executive/foo.pdf). Group by the immediate subfolder so each
// subfolder becomes its own collection instead of everything being flattened into one
// collection named after the top-level folder.
export function groupFilesByFolderPath<T extends { webkitRelativePath?: string }>(
  files: T[]
): { collection: string; files: T[] }[] {
  const groups = new Map<string, T[]>();
  let rootName = "New Folder";
  for (const f of files) {
    const rawPath = f.webkitRelativePath || "";
    const segments = rawPath.split("/").filter(Boolean);
    rootName = segments[0] || rootName;
    const key = segments.length >= 3 ? `${rootName}/${segments[1]}` : rootName;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  }
  return Array.from(groups, ([collection, groupFiles]) => ({ collection, files: groupFiles }));
}

export function jobStatusLabel(status: UploadJob["status"], S: typeof UI_STRINGS.vi): string {
  const map: Record<UploadJob["status"], string> = {
    queued: S.jobQueued,
    extracting: S.jobExtracting,
    chunking: S.jobChunking,
    embedding: S.jobEmbedding,
    completed: S.jobCompleted,
    failed: S.jobFailed,
  };
  return map[status];
}

export function SyncPanel({ onUploaded, onToast, targetCollection = "default", collections = [], lang = "vi" }: {
  onUploaded: (job: UploadJob) => void;
  onToast: (msg: string, type: Toast["type"]) => void;
  targetCollection?: string;
  collections?: Collection[];
  lang?: Lang;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const existingUploadRef = useRef<HTMLInputElement>(null);
  const syncMenuRef = useRef<HTMLDivElement>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ done: 0, total: 0 });
  const [syncMenu, setSyncMenu] = useState<null | "choose" | "existing">(null);
  const [existingTarget, setExistingTarget] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [nameDialog, setNameDialog] = useState<{ open: boolean; value: string }>({ open: false, value: "" });
  const [multiSyncGroups, setMultiSyncGroups] = useState<{ collection: string; files: File[] }[] | null>(null);
  const [multiSyncing, setMultiSyncing] = useState(false);
  const [sensitivity, setSensitivity] = useState<"public" | "internal" | "confidential" | "secret">("internal");
  const [duplicateQueue, setDuplicateQueue] = useState<{ files: File[]; collection: string; existingNames: string[] } | null>(null);

  useEffect(() => {
    if (!syncMenu) return;
    const close = (e: MouseEvent) => {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target as Node)) setSyncMenu(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [syncMenu]);

  const doUpload = async (files: File[], collection: string, force = false) => {
    const duplicates: { file: File; existingName: string }[] = [];
    for (const file of files) {
      const form = new FormData();
      form.append("file", file);
      form.append("collection", collection);
      form.append("sensitivity", sensitivity);
      if (force) form.append("force", "true");
      onToast(UI_STRINGS[lang].uploadingShort(file.name), "info");
      try {
        const res = await fetch("/ingest/upload", { method: "POST", body: form });
        if (res.status === 409) {
          const body = await res.json().catch(() => ({}));
          duplicates.push({ file, existingName: body?.detail?.filename || file.name });
          onToast(UI_STRINGS[lang].duplicateSkipped(file.name), "info");
          continue;
        }
        if (!res.ok) { onToast(UI_STRINGS[lang].uploadFailedShort(file.name), "error"); continue; }
        const data = await res.json();
        onUploaded({ jobId: data.job_id, filename: file.name, status: "queued" });
        setSyncProgress((p) => ({ ...p, done: p.done + 1 }));
      } catch { onToast(UI_STRINGS[lang].uploadFailedShort(file.name), "error"); }
    }
    if (duplicates.length > 0) {
      setDuplicateQueue({
        files: duplicates.map((d) => d.file),
        collection,
        existingNames: duplicates.map((d) => d.existingName),
      });
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    doUpload(valid, targetCollection);
  };

  const handleFolderPicked = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    if (!valid.length) { onToast("No supported files found in folder", "error"); return; }

    const groups = groupFilesByFolderPath(valid);
    if (groups.length > 1) {
      setMultiSyncGroups(groups);
      return;
    }

    setPendingFiles(valid);
    setNameDialog({ open: true, value: groups[0]?.collection || "New Folder" });
  };

  const confirmNewFolder = async () => {
    const name = nameDialog.value.trim();
    if (!name) return;
    setNameDialog({ open: false, value: "" });
    setSyncing(true);
    setSyncProgress({ done: 0, total: pendingFiles.length });
    await doUpload(pendingFiles, name);
    setSyncing(false);
    setPendingFiles([]);
  };

  const confirmMultiSync = async () => {
    if (!multiSyncGroups) return;
    const groups = multiSyncGroups;
    setMultiSyncGroups(null);
    setMultiSyncing(true);
    const total = groups.reduce((sum, g) => sum + g.files.length, 0);
    setSyncing(true);
    setSyncProgress({ done: 0, total });
    for (const g of groups) {
      await doUpload(g.files, g.collection);
    }
    setSyncing(false);
    setMultiSyncing(false);
  };

  const handleExistingUpload = async (files: FileList | null) => {
    if (!files || !existingTarget) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    if (!valid.length) return;
    setSyncing(true);
    setSyncProgress({ done: 0, total: valid.length });
    await doUpload(valid, existingTarget);
    setSyncing(false);
    setSyncMenu(null);
    setExistingTarget("");
  };

  const T = UI_STRINGS[lang];
  const otherCollections = collections.filter((c) => c.name !== "default");

  return (
    <div className="mx-3 mb-2 flex flex-col gap-1.5">
      <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv" multiple className="hidden"
        onChange={(e) => handleFiles(e.target.files)} />
      <input ref={folderInputRef} type="file" className="hidden" {...({ webkitdirectory: "" } as object)}
        onChange={(e) => handleFolderPicked((e.target as HTMLInputElement).files)} />
      <input ref={existingUploadRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv" multiple className="hidden"
        onChange={(e) => handleExistingUpload(e.target.files)} />

      {targetCollection !== "default" && (
        <p className="text-[10px] px-1 pb-0.5" style={{ color: "var(--muted-foreground)" }}>
          → <span style={{ color: "#93c5fd" }}>{targetCollection}</span>
        </p>
      )}

      <div className="flex items-center gap-1.5 px-1 pb-0.5">
        <span className="text-[10px]" style={{ color: "rgba(134,134,139,0.6)" }}>{T.sensitivityLabel}:</span>
        <select
          value={sensitivity}
          onChange={(e) => setSensitivity(e.target.value as typeof sensitivity)}
          className="text-[10px] rounded-md px-1.5 py-0.5 outline-none"
          style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
        >
          <option value="public" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityPublic}</option>
          <option value="internal" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityInternal}</option>
          <option value="confidential" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityConfidential}</option>
          <option value="secret" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivitySecret}</option>
        </select>
      </div>

      <button
        onClick={() => fileInputRef.current?.click()}
        className="flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] font-medium transition-opacity duration-200"
        style={{ border: "1px dashed rgba(255,255,255,0.1)", color: "#86868B" }}
       
       
      >
        <Upload size={12} />
        {T.uploadFiles}
      </button>

      <div className="relative" ref={syncMenuRef}>
        <button
          onMouseDown={() => { if (!syncing) setSyncMenu((m) => (m ? null : "choose")); }}
          disabled={syncing}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] font-medium transition-opacity duration-200"
          style={{
            border: "1px solid rgba(59,130,246,0.25)",
            color: syncing ? "#86868B" : "#93c5fd",
            background: "rgba(59,130,246,0.06)",
            cursor: syncing ? "not-allowed" : "pointer",
          }}
        >
          {syncing
            ? <><RefreshCw size={12} className="animate-spin" />{T.syncing(syncProgress.done, syncProgress.total)}</>
            : <><FolderOpen size={12} />{T.syncFolder}</>
          }
        </button>

        {syncMenu === "choose" && (
          <div className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl overflow-hidden"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", zIndex: 60, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
            <button
              onMouseDown={(e) => { e.stopPropagation(); setSyncMenu("existing"); setExistingTarget(""); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-[11px] transition-colors"
              style={{ color: "#c7c7cc" }}
             
             
            >
              <FolderOpen size={12} style={{ color: "#93c5fd" }} />
              {T.addToExisting}
            </button>
            <div style={{ height: 1, background: "rgba(255,255,255,0.05)" }} />
            <button
              onMouseDown={(e) => { e.stopPropagation(); setSyncMenu(null); setTimeout(() => folderInputRef.current?.click(), 0); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-[11px] transition-colors"
              style={{ color: "#c7c7cc" }}
             
             
            >
              <Plus size={12} style={{ color: "#86efac" }} />
              {T.createNewFolder}
            </button>
          </div>
        )}

        {syncMenu === "existing" && (
          <div className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl p-2"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", zIndex: 60, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
            <div className="flex items-center justify-between mb-1.5 px-1">
              <p className="text-[10px]" style={{ color: "rgba(134,134,139,0.7)" }}>{T.selectTargetFolder}</p>
              <button onMouseDown={() => setSyncMenu("choose")} className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{T.back}</button>
            </div>
            <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto scrollbar-thin mb-2">
              {otherCollections.length === 0
                ? <p className="text-[10px] px-2 py-1" style={{ color: "var(--muted-foreground)" }}>{T.noFoldersYet}</p>
                : otherCollections.map((c) => (
                  <button
                    key={c.name}
                    onMouseDown={() => setExistingTarget(c.name)}
                    className="flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] text-left transition-colors"
                    style={{ background: existingTarget === c.name ? "rgba(59,130,246,0.2)" : "transparent", color: existingTarget === c.name ? "#93c5fd" : "#c7c7cc" }}
                  >
                    <span className="flex items-center gap-1.5"><FolderOpen size={10} />{c.name}</span>
                    <span style={{ color: "var(--muted-foreground)", fontSize: 9 }}>{T.kbDocs(c.doc_count)}</span>
                  </button>
                ))
              }
            </div>
            <button
              disabled={!existingTarget}
              onMouseDown={() => existingUploadRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-opacity"
              style={{
                background: existingTarget ? "rgba(59,130,246,0.25)" : "rgba(255,255,255,0.04)",
                color: existingTarget ? "#93c5fd" : "rgba(134,134,139,0.4)",
                cursor: existingTarget ? "pointer" : "not-allowed",
              }}
            >
              <Upload size={10} />
              {existingTarget ? T.uploadTo(existingTarget) : T.selectFolderFirst}
            </button>
          </div>
        )}
      </div>

      {nameDialog.open && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-72" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.nameThisFolder}</p>
            <p className="text-[11px] mb-4" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.filesWillUpload(pendingFiles.length)}
            </p>
            <input
              value={nameDialog.value}
              onChange={(e) => setNameDialog((d) => ({ ...d, value: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") confirmNewFolder(); if (e.key === "Escape") { setNameDialog({ open: false, value: "" }); setPendingFiles([]); } }}
              autoFocus
              className="w-full text-[12px] rounded-xl px-3 py-2 mb-4 outline-none"
              style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#f5f5f7" }}
              placeholder={T.folderNamePlaceholder}
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setNameDialog({ open: false, value: "" }); setPendingFiles([]); }}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.cancel}
              </button>
              <button
                onClick={confirmNewFolder}
                disabled={!nameDialog.value.trim()}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-opacity"
                style={{ background: "#3B82F6", color: "white", opacity: nameDialog.value.trim() ? 1 : 0.4 }}
              >
                {T.upload}
              </button>
            </div>
          </div>
        </div>
      )}

      {multiSyncGroups && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-80" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.multiSyncTitle}</p>
            <p className="text-[11px] mb-3" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.multiSyncDesc(multiSyncGroups.length)}
            </p>
            <div className="flex flex-col gap-1 mb-4 max-h-52 overflow-y-auto scrollbar-thin">
              {multiSyncGroups.map((g) => (
                <div
                  key={g.collection}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px]"
                  style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                >
                  <span className="flex items-center gap-1.5 truncate"><FolderOpen size={11} style={{ color: "#93c5fd" }} />{g.collection}</span>
                  <span style={{ color: "rgba(134,134,139,0.6)", fontSize: 10 }} className="shrink-0 ml-2">{T.multiSyncFileCount(g.files.length)}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setMultiSyncGroups(null)}
                disabled={multiSyncing}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.cancel}
              </button>
              <button
                onClick={confirmMultiSync}
                disabled={multiSyncing}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-opacity"
                style={{ background: "#3B82F6", color: "white", opacity: multiSyncing ? 0.4 : 1 }}
              >
                {T.multiSyncConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {duplicateQueue && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-80" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.duplicateTitle}</p>
            <p className="text-[11px] mb-3" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.duplicateDesc(duplicateQueue.files.length)}
            </p>
            <div className="flex flex-col gap-1 mb-4 max-h-40 overflow-y-auto scrollbar-thin">
              {duplicateQueue.files.map((f, i) => (
                <div key={i} className="px-2.5 py-1.5 rounded-lg text-[11px] truncate" style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}>
                  {f.name}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setDuplicateQueue(null)}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.duplicateSkipAll}
              </button>
              <button
                onClick={() => {
                  const { files, collection } = duplicateQueue;
                  setDuplicateQueue(null);
                  doUpload(files, collection, true);
                }}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "#3B82F6", color: "white" }}
              >
                {T.duplicateUploadAnyway}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export const STATUS_FALLBACK_PCT: Record<UploadJob["status"], number> = {
  queued: 0, extracting: 10, chunking: 55, embedding: 65, completed: 100, failed: 100,
};

export function JobBadge({ job, onCancel, uiLang }: { job: UploadJob; onCancel?: () => void; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  const pct = job.progress ?? STATUS_FALLBACK_PCT[job.status];
  const isRunning = !["completed", "failed"].includes(job.status);
  const isStuck = isRunning && !!job.progressAt && (Date.now() - job.progressAt > 2 * 60 * 1000);
  const color = job.status === "completed" ? "#10b981" : job.status === "failed" ? "#ef4444" : isStuck ? "#f59e0b" : "#3B82F6";
  const icon = job.status === "completed"
    ? <CheckCircle size={11} style={{ color: "#10b981" }} />
    : job.status === "failed"
    ? <AlertCircle size={11} style={{ color: "#ef4444" }} />
    : isStuck
    ? <AlertCircle size={11} style={{ color: "#f59e0b" }} />
    : <Loader size={11} className="animate-spin" style={{ color: "#3B82F6" }} />;

  return (
    <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg mx-3 mb-1"
      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
      {icon}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <p className="text-[11px] truncate max-w-[110px]" style={{ color: isRunning ? "#d1d1d6" : color }}>
            {job.filename}
          </p>
          <span className="text-[10px] shrink-0 ml-1" style={{ color }}>
            {pct}%
          </span>
        </div>
        <div className="h-[3px] rounded-full w-full" style={{ background: "rgba(255,255,255,0.07)" }}>
          <div
            className="h-[3px] rounded-full transition-opacity duration-500"
            style={{
              width: `${pct}%`,
              background: job.status === "failed"
                ? "#ef4444"
                : isStuck
                ? "#f59e0b"
                : job.status === "completed" ? "#10b981" : "var(--primary)",
            }}
          />
        </div>
        <p className="text-[10px] mt-0.5" style={{ color: isStuck ? "#f59e0b" : "rgba(134,134,139,0.6)" }}>
          {isStuck ? S.jobStuck : jobStatusLabel(job.status, S)}
        </p>
      </div>
      {isRunning && onCancel && (
        <button
          onClick={onCancel}
          title={S.cancelJob} aria-label={S.cancelJob}
          className="shrink-0 rounded p-0.5 transition-colors"
          style={{ color: "var(--muted-foreground)" }}
         
         
        >
          <X size={11} />
        </button>
      )}
    </div>
  );
}
