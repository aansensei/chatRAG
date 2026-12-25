import { ChatImageStrip, draftPreview } from "./ChatImageStrip";
import { Check, ChevronDown, Copy, ExternalLink, Globe, Pencil, RotateCcw, ThumbsDown, ThumbsUp, X as XIcon } from "lucide-react";
import { IMAGE_PREVIEW_MEMORY } from "../chatImageMemory";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { LogoIcon } from "./Logo";
import { MarkdownRenderer, SourceChip, sourceNumber } from "./Markdown";
import { type Message, type Source } from "../types";
import { WaitingIndicator } from "./WaitingIndicator";
import { useEffect, useRef, useState } from "react";

export function ChatMessage({
  message,
  onSourceClick,
  onOpenSource,
  activeSource,
  onFollowUp,
  onRegenerate,
  onSuggestWebSearch,
  onFeedback,
  onEdit,
  uiLang,
  availableModels,
}: {
  message: Message;
  onSourceClick: (source: Source) => void;
  onOpenSource: (source: Source) => void;
  activeSource: string | null;
  onFollowUp?: (text: string) => void;
  onSuggestWebSearch?: () => void;
  onRegenerate?: (modelId?: string) => void;
  onFeedback?: (rating: "up" | "down") => void;
  onEdit?: (newContent: string) => void;
  uiLang: Lang;
  availableModels?: { id: string; label: string; providerLabel: string }[];
}) {
  const S = UI_STRINGS[uiLang];
  const [copied, setCopied] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [webSearchSuggestionState, setWebSearchSuggestionState] = useState<"pending" | "confirmed" | "declined" | "dismissed">("pending");
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isEditing || !editTextareaRef.current) return;
    const el = editTextareaRef.current;
    el.focus();
    el.select();
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = el.scrollHeight > 300 ? "auto" : "hidden";
  }, [isEditing]);

  useEffect(() => {
    if (!modelPickerOpen) return;
    const close = (e: MouseEvent) => {
      if (modelPickerRef.current?.contains(e.target as Node)) return;
      setModelPickerOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [modelPickerOpen]);
  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleCitationClick = (src: Source) => {
    if (!message.sources) return;
    const position = message.sources.indexOf(src) + 1;
    if (position <= 0) return;
    const n = sourceNumber(message.sources, src);

    if (position > 3) {
      setSourcesExpanded(true);
    }

    onOpenSource(src);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => {
      const elementId = `source-${message.id}-${n}`;
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
        el.classList.add("source-card-highlight");
        setTimeout(() => {
          el.classList.remove("source-card-highlight");
        }, 800);
      }
    }, position > 3 ? 100 : 0);
  };

  if (message.role === "user") {
    const startEdit = () => { setEditValue(message.content); setIsEditing(true); };
    const cancelEdit = () => { setIsEditing(false); setEditValue(message.content); };
    const submitEdit = () => {
      const trimmed = editValue.trim();
      if (!trimmed || !onEdit || trimmed === message.content.trim()) { setIsEditing(false); return; }
      onEdit(trimmed);
      setIsEditing(false);
    };

    if (isEditing) {
      return (
        <div className="flex justify-end mb-6">
          <div className="max-w-[70%] w-full flex flex-col items-end gap-2">
            <textarea
              ref={editTextareaRef}
              value={editValue}
              onChange={(e) => {
                setEditValue(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${e.target.scrollHeight}px`;
                e.target.style.overflowY = e.target.scrollHeight > 300 ? "auto" : "hidden";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitEdit(); }
                if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
              }}
              rows={1}
              className="selectable-text w-full px-4 py-3 text-sm leading-relaxed resize-none outline-none"
              style={{ background: "#2C2C2E", borderRadius: "18px", color: "#F5F5F7", border: "1px solid rgba(59,130,246,0.4)", maxHeight: "300px", overflowY: "hidden" }}
            />
            <div className="flex items-center gap-2">
              <button
                onClick={cancelEdit}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors"
                style={{ background: "rgba(255,255,255,0.06)", color: "#d1d1d6" }}
              >
                {S.editCancelBtn}
              </button>
              <button
                onClick={submitEdit}
                disabled={!editValue.trim() || editValue.trim() === message.content.trim()}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors"
                style={{
                  background: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "var(--primary)" : "rgba(255,255,255,0.06)",
                  color: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "#fff" : "rgba(255,255,255,0.25)",
                  cursor: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "pointer" : "not-allowed",
                }}
              >
                {S.editSendBtn}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-end mb-6 group/msg">
        {message.images && message.images.length > 0 && (
          <div className="max-w-[70%] mb-2 flex flex-col items-end gap-1">
            <ChatImageStrip
              images={message.images.map((img) => draftPreview(img, IMAGE_PREVIEW_MEMORY))}
              removeLabel={S.removeImage}
              attachedLabel={S.imageAttached}
              missingPreviewLabel={S.imageAttachedReload}
            />
            {!message.images.some((img) => IMAGE_PREVIEW_MEMORY[img.id]) && (
              <p className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.imageAttachedReload}</p>
            )}
          </div>
        )}
        <div
          className="selectable-text max-w-[70%] px-4 py-3 text-sm leading-relaxed"
          style={{ background: "#2C2C2E", borderRadius: "18px 18px 4px 18px", color: "#F5F5F7", overflowWrap: "anywhere", wordBreak: "break-word" }}
        >
          {message.content}
        </div>
        <div className="flex items-center gap-1.5 mt-1.5 mr-1 opacity-0 group-hover/msg:opacity-100 transition-opacity duration-200">
          <button
            onClick={() => copyText(message.content)}
            title={S.copyBtn} aria-label={S.copyBtn}
            className="w-7 h-7 rounded-full flex items-center justify-center transition-colors"
            style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
           
           
          >
            {copied ? <Check size={13} style={{ color: "#10b981" }} /> : <Copy size={13} />}
          </button>
          {onEdit && (
            <button
              onClick={startEdit}
              title={S.editPromptTitle}
              aria-label={S.editPromptAria}
              className="ui-icon-btn w-7 h-7"
              style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
             
             
            >
              <Pencil size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3 mb-8 group/msg">
      <LogoIcon size={24} />
      <div className="flex-1 min-w-0">
        <div className="selectable-text text-sm leading-[1.7] mb-3" style={{ color: "var(--foreground)", minHeight: message.isStreaming ? "1.7em" : undefined }}>
          <MarkdownRenderer content={message.content} sources={message.sources} onSourceClick={handleCitationClick} />
        </div>

        {message.confidence !== undefined && message.confidence !== null && message.confidence >= 0.55 && !message.isStreaming && (
          <div className="sources-enter inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium mb-2.5" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)", color: "var(--muted-foreground)", borderRadius: "var(--radius-control)" }} title={S.sourceMatchHint}>
            <span>{Math.round(message.confidence * 100)}% {S.sourceMatch}</span>
          </div>
        )}

        {message.suggestWebSearch && webSearchSuggestionState !== "dismissed" && onSuggestWebSearch && (
          <div
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl mb-3 transition-colors duration-300"
            style={{
              background: webSearchSuggestionState === "confirmed" ? "rgba(34,197,94,0.06)" : webSearchSuggestionState === "declined" ? "rgba(239,68,68,0.06)" : "rgba(59,130,246,0.06)",
              border: `1px solid ${webSearchSuggestionState === "confirmed" ? "rgba(34,197,94,0.18)" : webSearchSuggestionState === "declined" ? "rgba(239,68,68,0.18)" : "rgba(59,130,246,0.18)"}`,
            }}
          >
            {webSearchSuggestionState === "confirmed" ? (
              <Check size={13} style={{ color: "#4ade80", flexShrink: 0 }} className="animate-pop-in" />
            ) : webSearchSuggestionState === "declined" ? (
              <XIcon size={13} style={{ color: "#f87171", flexShrink: 0 }} className="animate-pop-in" />
            ) : (
              <Globe size={13} style={{ color: "#93c5fd", flexShrink: 0 }} />
            )}
            <p className="flex-1 text-[12px]" style={{ color: "#c7c7cc" }}>
              {webSearchSuggestionState === "confirmed" ? S.webSearchSuggestionConfirmed : webSearchSuggestionState === "declined" ? S.webSearchSuggestionDeclined : S.webSearchSuggestion}
            </p>
            {webSearchSuggestionState === "pending" && (
              <div className="flex gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    setWebSearchSuggestionState("confirmed");
                    onSuggestWebSearch();
                    setTimeout(() => setWebSearchSuggestionState("dismissed"), 1400);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                  style={{ background: "rgba(59,130,246,0.18)", color: "#93c5fd" }}
                >
                  {S.webSearchSuggestionYes}
                </button>
                <button
                  onClick={() => {
                    setWebSearchSuggestionState("declined");
                    setTimeout(() => setWebSearchSuggestionState("dismissed"), 1400);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                  style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                >
                  {S.webSearchSuggestionNo}
                </button>
              </div>
            )}
          </div>
        )}

        {!message.isStreaming && message.sources && message.sources.length > 0 && (() => {
          const SHOW = 3;
          const visible = sourcesExpanded ? message.sources : message.sources.slice(0, SHOW);
          const hidden = message.sources.length - SHOW;
          return (
            <div className="mt-3 sources-enter">
              <div className="flex flex-wrap gap-2">
                {visible.map((src) => {
                  const n = sourceNumber(message.sources!, src);
                  return (
                    <SourceChip
                      key={src.id}
                      id={`source-${message.id}-${n}`}
                      source={src}
                      onClick={() => onSourceClick(src)}
                      active={activeSource === src.id}
                      number={n}
                    />
                  );
                })}
                {!sourcesExpanded && hidden > 0 && (
                  <button
                    onClick={() => setSourcesExpanded(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                    style={{ background: "rgba(28,28,30,0.9)", border: "1px solid rgba(255,255,255,0.07)", color: "#86868B" }}
                  >
                    <ChevronDown size={10} />
                    {S.moreSources(hidden)}
                  </button>
                )}
                {sourcesExpanded && hidden > 0 && (
                  <button
                    onClick={() => setSourcesExpanded(false)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                    style={{ background: "rgba(28,28,30,0.9)", border: "1px solid rgba(255,255,255,0.07)", color: "#86868B" }}
                  >
                    <ChevronDown size={10} style={{ transform: "rotate(180deg)" }} />
                    {S.collapseSources}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {message.webSources && message.webSources.length > 0 && !message.isStreaming && (
          <div className="mt-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Globe size={10} style={{ color: "#86868B" }} />
              <span className="text-[11px]" style={{ color: "#86868B" }}>{S.webSourcesLabel}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {message.webSources.map((src, i) => (
                <a
                  key={i}
                  href={src.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                  style={{
                    background: "rgba(59,130,246,0.07)",
                    border: "1px solid rgba(59,130,246,0.2)",
                    color: "#93C5FD",
                    textDecoration: "none",
                    maxWidth: 200,
                  }}
                  title={src.title}
                 
                 
                >
                  <Globe size={10} style={{ flexShrink: 0 }} />
                  <span className="truncate">{src.domain}</span>
                  <ExternalLink size={9} style={{ flexShrink: 0, opacity: 0.6 }} />
                </a>
              ))}
            </div>
          </div>
        )}

        {message.followUps && message.followUps.length > 0 && !message.isStreaming && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.followUps.map((f, idx) => (
              <button
                key={idx}
                onClick={() => onFollowUp?.(f)}
                className="px-3 py-1.5 rounded-full text-[11px] transition-opacity"
                style={{ background: "rgba(59,130,246,0.10)", border: "1px solid rgba(59,130,246,0.28)", color: "var(--foreground)" }}
              >
                {f}
              </button>
            ))}
          </div>
        )}

        <div
          className="mt-2 flex items-center gap-3 opacity-0 group-hover/msg:opacity-100 transition-opacity duration-200"
          style={message.feedback ? { opacity: 1 } : undefined}
        >
          <button
            onClick={() => copyText(message.content)}
            className="flex items-center gap-1.5"
            style={{ color: "#86868B" }}
           
           
          >
            {copied ? <Check size={11} style={{ color: "#10b981" }} /> : <Copy size={11} />}
            <span className="text-[10px]">{copied ? S.copiedBtn : S.copyBtn}</span>
          </button>
          {onFeedback && !message.isStreaming && (
            <>
              <button
                onClick={() => onFeedback("up")}
                title={S.feedbackGoodTitle}
                style={{ color: message.feedback === "up" ? "#10b981" : "#86868B" }}
              >
                <ThumbsUp size={11} fill={message.feedback === "up" ? "#10b981" : "none"} />
              </button>
              <button
                onClick={() => onFeedback("down")}
                title={S.feedbackBadTitle}
                style={{ color: message.feedback === "down" ? "#f87171" : "#86868B" }}
              >
                <ThumbsDown size={11} fill={message.feedback === "down" ? "#f87171" : "none"} />
              </button>
            </>
          )}
          {onRegenerate && !message.isStreaming && (
            <div className="relative flex items-center" ref={modelPickerRef}>
              <button
                onClick={() => onRegenerate()}
                title={S.regenerateTitle}
                className="flex items-center gap-1.5"
                style={{ color: "#86868B" }}
              >
                <RotateCcw size={11} />
                <span className="text-[10px]">{S.regenerateBtn}</span>
              </button>
              {availableModels && availableModels.length > 0 && (
                <button
                  onClick={() => setModelPickerOpen((v) => !v)}
                  title={S.regenerateWithModelTitle}
                  className="ml-0.5 flex items-center"
                  style={{ color: modelPickerOpen ? "#d1d1d6" : "#86868B" }}
                 
                 
                >
                  <ChevronDown size={11} />
                </button>
              )}
              {modelPickerOpen && (
                <div
                  className="absolute left-0 bottom-full mb-2 rounded-xl overflow-hidden z-50 py-1 scrollbar-thin"
                  style={{ minWidth: 200, maxHeight: 260, overflowY: "auto", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="px-3 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.regenerateModelMenuHeader}</p>
                  </div>
                  {availableModels.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => { setModelPickerOpen(false); onRegenerate(m.id); }}
                      className="ui-menu-item w-full flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <span className="truncate">{m.label}</span>
                      <span className="text-[9px] shrink-0" style={{ color: "rgba(134,134,139,0.6)" }}>{m.providerLabel}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RAGProcessing({ step, label, sources, uiLang }: { step: string; label?: string; sources: string[]; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  const fallback: Record<string, string> = {
    "web-search": S.stepWebSearch(""),
    embedding: S.stepEmbedding(""),
    searching: S.stepSearching(""),
    filtering: S.stepFiltering,
    generating: S.stepGenerating,
  };
  return (
    <WaitingIndicator
      stepLabel={label || fallback[step] || step}
      sources={sources}
      readingLabel={S.readingFile}
      moreLabel={S.moreSources}
      collapseLabel={S.collapseSources}
    />
  );
}
