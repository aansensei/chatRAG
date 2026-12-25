import { Brain, Check, ChevronDown, ChevronRight, Database, FileText, FileType2, FolderOpen, Gauge, Table2, Zap } from "lucide-react";
import { type ChatScope, type Collection } from "../types";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { useEffect, useMemo, useRef, useState } from "react";

export function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf")  return <FileText size={12} style={{ color: "#f87171", flexShrink: 0 }} />;
  if (ext === "xlsx" || ext === "xls") return <Table2 size={12} style={{ color: "#4ade80", flexShrink: 0 }} />;
  if (ext === "docx" || ext === "doc") return <FileType2 size={12} style={{ color: "#60a5fa", flexShrink: 0 }} />;
  return <FileText size={12} style={{ color: "#a3a3a3", flexShrink: 0 }} />;
}

export function ScopePicker({ scope, collections, onChange }: {
  scope: ChatScope;
  collections: Collection[];
  onChange: (s: ChatScope) => void;
}) {
  const [open, setOpen] = useState(false);
  const total = collections.reduce((s, c) => s + c.doc_count, 0);

  const selectedCols = scope.type === "selected" ? scope.collections : [];
  const selectedCount = scope.type === "selected"
    ? selectedCols.reduce((s, n) => s + (collections.find(c => c.name === n)?.doc_count ?? 0), 0)
    : total;

  const label = scope.type === "all"
    ? `All · ${total} files`
    : selectedCols.length === 1
      ? `${selectedCols[0]} · ${selectedCount} files`
      : `${selectedCols.length} folders · ${selectedCount} files`;

  const toggle = (name: string) => {
    const cur = scope.type === "selected" ? scope.collections : [];
    const next = cur.includes(name) ? cur.filter(c => c !== name) : [...cur, name];
    onChange(next.length === 0 ? { type: "all" } : { type: "selected", collections: next });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-scope-picker]")) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="relative" data-scope-picker="">
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
        style={{
          border: `1px solid ${scope.type === "selected" ? "rgba(59,130,246,0.4)" : "rgba(255,255,255,0.1)"}`,
          color: scope.type === "selected" ? "#93c5fd" : "rgba(134,134,139,0.7)",
          background: scope.type === "selected" ? "rgba(59,130,246,0.1)" : "transparent",
        }}
      >
        <FolderOpen size={11} />
        {label}
        <ChevronDown size={10} />
      </button>

      {open && (
        <div
          className="absolute bottom-full mb-2 left-0 rounded-xl overflow-hidden z-50"
          style={{ minWidth: 220, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 -8px 32px rgba(0,0,0,0.5)" }}
          data-scope-picker=""
        >
          <button
            onClick={() => { onChange({ type: "all" }); setOpen(false); }}
            className="w-full flex items-center justify-between px-3 py-2.5 text-[12px] transition-colors"
            style={{
              background: scope.type === "all" ? "rgba(59,130,246,0.12)" : "transparent",
              color: scope.type === "all" ? "#93c5fd" : "#c7c7cc",
              borderBottom: "1px solid rgba(255,255,255,0.06)",
            }}
           
           
          >
            <span className="flex items-center gap-2 font-medium">
              {scope.type === "all" && <span style={{ color: "#93c5fd" }}>✓</span>}
              All files
            </span>
            <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{total}</span>
          </button>

          {collections.map(col => {
            const isSelected = scope.type === "selected" && selectedCols.includes(col.name);
            return (
              <button
                key={col.name}
                onClick={() => toggle(col.name)}
                className="w-full flex items-center justify-between px-3 py-2 text-[12px] transition-colors"
                style={{
                  background: isSelected ? "rgba(59,130,246,0.1)" : "transparent",
                  color: isSelected ? "#93c5fd" : "#c7c7cc",
                }}
              >
                <span className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded flex items-center justify-center text-[9px]"
                    style={{ border: `1px solid ${isSelected ? "#93c5fd" : "rgba(255,255,255,0.2)"}`, color: "#93c5fd" }}>
                    {isSelected ? "✓" : ""}
                  </span>
                  <FolderOpen size={11} style={{ opacity: 0.6 }} />
                  {col.name}
                </span>
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{col.doc_count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ContextBar({
  scope, collections, hybridMode, totalDocs, onScopeChange, onHybridChange, effort, onEffortChange, uiLang,
}: {
  scope: ChatScope;
  collections: Collection[];
  hybridMode: boolean;
  totalDocs: number;
  onScopeChange: (s: ChatScope) => void;
  onHybridChange: (h: boolean) => void;
  effort: "fast" | "balanced" | "reasoning";
  onEffortChange: (e: "fast" | "balanced" | "reasoning") => void;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  const [open, setOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Collections named "Parent/Child" are grouped under a virtual parent here too,
  // matching the sidebar/KB browser, otherwise this dropdown lists them flat and
  // ungrouped next to unrelated top-level folders.
  const groupedCollections = useMemo(() => {
    type Entry =
      | { kind: "flat"; name: string; doc_count: number }
      | { kind: "group"; name: string; totalCount: number; children: { fullName: string; label: string; doc_count: number }[] };
    const flat: Collection[] = [];
    const groups: Record<string, { fullName: string; label: string; doc_count: number }[]> = {};
    for (const col of collections) {
      const slashIdx = col.name.indexOf("/");
      if (slashIdx === -1) {
        flat.push(col);
      } else {
        const parent = col.name.slice(0, slashIdx);
        const label = col.name.slice(slashIdx + 1);
        (groups[parent] ??= []).push({ fullName: col.name, label, doc_count: col.doc_count });
      }
    }
    const entries: Entry[] = flat.map((c) => ({ kind: "flat", name: c.name, doc_count: c.doc_count }));
    for (const [parent, children] of Object.entries(groups)) {
      children.sort((a, b) => a.label.localeCompare(b.label));
      entries.push({ kind: "group", name: parent, totalCount: children.reduce((sum, c) => sum + c.doc_count, 0), children });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return entries;
  }, [collections]);

  const selectedNames = scope.type === "selected" ? scope.collections : [];
  const label = scope.type === "all"
    ? `${S.allFolders} · ${totalDocs}`
    : selectedNames.length === 1
      ? `${selectedNames[0]} · ${collections.find(c => c.name === selectedNames[0])?.doc_count ?? 0}`
      : S.foldersSelected(selectedNames.length);

  const toggle = (name: string) => {
    const cur = scope.type === "selected" ? scope.collections : [];
    const next = cur.includes(name) ? cur.filter((c) => c !== name) : [...cur, name];
    onScopeChange(next.length === 0 ? { type: "all" } : { type: "selected", collections: next });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pb-2">
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-opacity"
          style={{
            background: scope.type === "all" ? "rgba(255,255,255,0.05)" : "rgba(59,130,246,0.12)",
            border: `1px solid ${scope.type === "all" ? "rgba(255,255,255,0.1)" : "rgba(59,130,246,0.3)"}`,
            color: scope.type === "all" ? "#86868B" : "#93c5fd",
            whiteSpace: "nowrap",
          }}
        >
          {scope.type === "all" ? <Database size={10} /> : <FolderOpen size={10} />}
          {label}
          <ChevronDown size={9} style={{ opacity: 0.6, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
        </button>

        {open && (
          <div className="absolute bottom-full left-0 mb-1.5 rounded-xl overflow-hidden"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 -8px 32px rgba(0,0,0,0.5)", zIndex: 200, minWidth: 210 }}>
            <div className="p-1">
              <button
                onClick={() => { onScopeChange({ type: "all" }); setOpen(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                style={{ background: scope.type === "all" ? "rgba(59,130,246,0.12)" : "transparent", color: scope.type === "all" ? "#93c5fd" : "#c7c7cc" }}
              >
                <Database size={11} style={{ flexShrink: 0 }} />
                <span className="flex-1">{S.allFolders}</span>
                <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{totalDocs}</span>
                {scope.type === "all" && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
              </button>
              {collections.length > 0 && (
                <div style={{ height: 1, background: "rgba(255,255,255,0.05)", margin: "2px 8px" }} />
              )}
              {groupedCollections.map((entry) => {
                if (entry.kind === "flat") {
                  const sel = selectedNames.includes(entry.name);
                  return (
                    <button
                      key={entry.name}
                      onClick={() => toggle(entry.name)}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                      style={{ background: sel ? "rgba(59,130,246,0.1)" : "transparent", color: sel ? "#93c5fd" : "#c7c7cc" }}
                    >
                      <FolderOpen size={11} style={{ flexShrink: 0 }} />
                      <span className="flex-1 truncate">{entry.name}</span>
                      <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{entry.doc_count}</span>
                      {sel && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
                    </button>
                  );
                }
                const isExpanded = expandedGroups.has(entry.name);
                return (
                  <div key={entry.name}>
                    <button
                      onClick={() => setExpandedGroups((prev) => {
                        const next = new Set(prev);
                        next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                        return next;
                      })}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                      style={{ color: "#c7c7cc" }}
                    >
                      {isExpanded ? <ChevronDown size={10} style={{ flexShrink: 0 }} /> : <ChevronRight size={10} style={{ flexShrink: 0 }} />}
                      <FolderOpen size={11} style={{ flexShrink: 0 }} />
                      <span className="flex-1 truncate font-semibold">{entry.name}</span>
                      <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{entry.totalCount}</span>
                    </button>
                    {isExpanded && entry.children.map((child) => {
                      const sel = selectedNames.includes(child.fullName);
                      return (
                        <button
                          key={child.fullName}
                          onClick={() => toggle(child.fullName)}
                          className="w-full flex items-center gap-2 py-2 rounded-lg text-[11px] text-left transition-colors"
                          style={{ paddingLeft: 26, paddingRight: 12, background: sel ? "rgba(59,130,246,0.1)" : "transparent", color: sel ? "#93c5fd" : "#c7c7cc" }}
                         
                         
                        >
                          <FolderOpen size={11} style={{ flexShrink: 0 }} />
                          <span className="flex-1 truncate">{child.label}</span>
                          <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{child.doc_count}</span>
                          {sel && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => onHybridChange(!hybridMode)}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-opacity duration-200 shrink-0"
        style={{
          background: hybridMode ? "var(--primary)" : "rgba(255,255,255,0.04)",
          border: `1px solid ${hybridMode ? "rgba(59,130,246,0.5)" : "rgba(255,255,255,0.08)"}`,
          color: hybridMode ? "#fff" : "var(--muted-foreground)",
        }}
      >
        {S.hybridLabel}
      </button>

      <div className="flex items-center rounded-lg overflow-hidden shrink-0" style={{ border: "1px solid rgba(255,255,255,0.08)" }}>
        {([
          ["fast", Zap, S.effortFast, S.effortFastTitle],
          ["balanced", Gauge, S.effortBalanced, S.effortBalancedTitle],
          ["reasoning", Brain, S.effortReasoning, S.effortReasoningTitle],
        ] as const).map(([key, Icon, label, title]) => (
          <button
            key={key}
            onClick={() => onEffortChange(key)}
            title={title}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium transition-opacity duration-150"
            style={{
              background: effort === key ? "rgba(59,130,246,0.18)" : "transparent",
              color: effort === key ? "#93c5fd" : "rgba(134,134,139,0.6)",
            }}
           
           
          >
            <Icon size={10} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
