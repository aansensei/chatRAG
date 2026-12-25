import { AlertCircle, Check, Copy, Loader, RefreshCw, Square, X } from "lucide-react";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { getProviderOfModel, isAnthropicModel, isCerebrasModel, isGeminiModel, isGroqModel, isOpenAIModel, isOpenRouterModel } from "../models";
import { useRef, useState } from "react";

export async function translateStreamDirect(
  text: string,
  apiKey: string,
  _provider: string,
  onChunk: (t: string) => void,
  onDone: () => void,
  onError: (msg: string) => void,
  model?: string
) {
  try {
    const resp = await fetch("/chat/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, api_key: apiKey || null, model: model || null }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err?.detail || `HTTP ${resp.status}`);
    }
    const reader = resp.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        try {
          const json = JSON.parse(raw);
          if (json.type === "token" && json.token) onChunk(json.token);
        } catch {}
      }
    }
    onDone();
  } catch (err: unknown) {
    onError(err instanceof Error ? err.message : "Lỗi không xác định");
  }
}

export const CJK_RESIDUAL_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/g;

export function countResidualCJK(text: string): number {
  return (text.match(CJK_RESIDUAL_RE) || []).length;
}

export function TranslatorPanel({
  apiKeyGemini,
  apiKeyGroq,
  apiKeyOpenRouter,
  apiKeyOpenAI,
  apiKeyCerebras,
  apiKeyAnthropic,
  activeModel,
  serverProviders,
  uiLang,
}: {
  apiKeyGemini: string;
  apiKeyGroq: string;
  apiKeyOpenRouter: string;
  apiKeyOpenAI: string;
  apiKeyCerebras: string;
  apiKeyAnthropic: string;
  activeModel: string;
  serverProviders: Record<string, boolean>;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  const [jpInput, setJpInput] = useState("");
  const [vnOutput, setVnOutput] = useState("");
  const [txStatus, setTxStatus] = useState<"idle" | "loading" | "streaming" | "done" | "error">("idle");
  const [txError, setTxError] = useState("");
  const [txCopied, setTxCopied] = useState(false);
  const txAbortRef = useRef(false);

  const getTranslateProvider = (): { key: string; provider: string; model: string } => {
    const provider = getProviderOfModel(activeModel);
    if (isGeminiModel(activeModel) && apiKeyGemini) return { key: apiKeyGemini, provider, model: activeModel };
    if (isGroqModel(activeModel) && apiKeyGroq) return { key: apiKeyGroq, provider, model: activeModel };
    if (isOpenRouterModel(activeModel) && apiKeyOpenRouter) return { key: apiKeyOpenRouter, provider, model: activeModel };
    if (isCerebrasModel(activeModel) && apiKeyCerebras) return { key: apiKeyCerebras, provider, model: activeModel };
    if (isOpenAIModel(activeModel) && apiKeyOpenAI) return { key: apiKeyOpenAI, provider, model: activeModel };
    if (isAnthropicModel(activeModel) && apiKeyAnthropic) return { key: apiKeyAnthropic, provider, model: activeModel };
    return { key: "", provider, model: activeModel };
  };

  const handleTranslate = async () => {
    if (!jpInput.trim() || txStatus === "loading" || txStatus === "streaming") return;
    const prov = getTranslateProvider();
    if (!prov.key && !serverProviders[prov.provider]) {
      setTxError(S.txNoApiKey(prov.provider));
      setTxStatus("error");
      return;
    }
    txAbortRef.current = false;
    setVnOutput("");
    setTxError("");
    setTxStatus("loading");
    await new Promise((r) => setTimeout(r, 180));
    if (txAbortRef.current) return;
    setTxStatus("streaming");
    translateStreamDirect(
      jpInput,
      prov.key,
      prov.provider,
      (chunk) => { if (!txAbortRef.current) setVnOutput((p) => p + chunk); },
      () => { if (!txAbortRef.current) setTxStatus("done"); },
      (msg) => { setTxError(msg); setTxStatus("error"); },
      prov.model
    );
  };

  const handleAbort = () => {
    txAbortRef.current = true;
    setTxStatus("idle");
  };

  const handleReset = () => {
    txAbortRef.current = true;
    setJpInput("");
    setVnOutput("");
    setTxStatus("idle");
    setTxError("");
  };

  const isLoading = txStatus === "loading";
  const isStreaming = txStatus === "streaming";
  const prov = getTranslateProvider();
  const txProgress = txStatus === "done" ? 100
    : txStatus === "streaming" ? Math.min(95, Math.round((vnOutput.length / Math.max(1, jpInput.length * 1.7)) * 100))
    : txStatus === "loading" ? 5
    : 0;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
      {/* Translator header bar */}
      <div
        className="shrink-0 flex items-center justify-between px-6 py-2.5"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-semibold" style={{ color: "#F5F5F7" }}>{S.translatorTitle}</span>
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.25)", color: "#fca5a5" }}
          >
            {S.translatorPair}
          </span>
          {(prov.key || serverProviders[prov.provider]) && (
            <span
              className="px-2 py-0.5 rounded-full text-[10px]"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "#86868B" }}
            >
              {S.txViaProvider(prov.provider, !prov.key && !!serverProviders[prov.provider])}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isStreaming && (
            <button
              onClick={handleAbort}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium"
              style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }}
            >
              <Square size={10} fill="#f87171" />
              {S.stopBtn}
            </button>
          )}
          {(jpInput || vnOutput) && !isStreaming && (
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] transition-opacity"
              style={{ border: "1px solid rgba(255,255,255,0.1)", color: "#86868B" }}
             
             
            >
              <RefreshCw size={11} />
              {S.txResetBtn}
            </button>
          )}
        </div>
      </div>

      {/* 2-panel layout */}
      <div className="flex-1 flex min-h-0">
        {/* Left panel, JP input */}
        <div
          className="flex-1 flex flex-col min-w-0"
          style={{ borderRight: "1px solid rgba(255,255,255,0.06)" }}
        >
          <div
            className="shrink-0 flex items-center justify-between px-4 py-2"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
          >
            <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: "#86868B" }}>
              {S.txJapaneseLabel}
            </span>
            {jpInput && (
              <div className="flex items-center gap-2">
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>
                  {S.txCharCount(jpInput.length)}
                </span>
                <button
                  onClick={() => setJpInput("")}
                  className="ui-icon-btn w-6 h-6"
                  aria-label={S.clearJpInput}
                  title={S.clearJpInput}
                  style={{ color: "var(--muted-foreground)" }}
                 
                 
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>

          <textarea
            value={jpInput}
            onChange={(e) => setJpInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleTranslate(); } }}
            placeholder={`${S.jpPastePlaceholder}\n\n${S.txCtrlEnterHint}`}
            className="flex-1 bg-transparent resize-none outline-none p-4 text-sm leading-relaxed scrollbar-hide"
            style={{
              color: "#F5F5F7",
              caretColor: "#3B82F6",
              fontFamily: "inherit",
              minHeight: 0,
            }}
            spellCheck={false}
          />

          <div
            className="shrink-0 flex items-center justify-end px-4 py-2.5 gap-2"
            style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}
          >
            <button
              onClick={handleTranslate}
              disabled={!jpInput.trim() || isLoading || isStreaming}
              className="flex items-center gap-2 px-5 py-1.5 rounded-full text-[12px] font-semibold transition-opacity duration-200"
              style={{
                background: jpInput.trim() && !isLoading && !isStreaming
                  ? "var(--primary)"
                  : "rgba(255,255,255,0.06)",
                color: jpInput.trim() && !isLoading && !isStreaming ? "#fff" : "rgba(134,134,139,0.4)",
                cursor: !jpInput.trim() || isLoading || isStreaming ? "not-allowed" : "pointer",
              }}
            >
              {isLoading || isStreaming ? (
                <><Loader size={11} className="animate-spin" />{S.txTranslating}</>
              ) : (
                S.txTranslateBtn
              )}
            </button>
          </div>
        </div>

        {/* Right panel, VN output */}
        <div className="flex-1 flex flex-col min-w-0">
          <div
            className="shrink-0 flex items-center justify-between px-4 py-2"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
          >
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: "#86868B" }}>
                {S.txVietnameseLabel}
              </span>
              {txStatus === "streaming" && (
                <span className="text-[10px]" style={{ color: "#3B82F6" }}>{S.txProgressLabel(txProgress)}</span>
              )}
              {txStatus === "done" && (
                <span className="text-[10px]" style={{ color: "#10b981" }}>{S.txDoneLabel}</span>
              )}
              {txStatus === "error" && (
                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.txErrorLabel}</span>
              )}
            </div>
            {vnOutput && !isStreaming && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(vnOutput);
                  setTxCopied(true);
                  setTimeout(() => setTxCopied(false), 1500);
                }}
                className="flex items-center gap-1 text-[10px] transition-opacity"
                style={{ color: txCopied ? "#10b981" : "#86868B" }}
              >
                {txCopied ? <Check size={11} /> : <Copy size={11} />}
                {txCopied ? S.copiedBtn : S.copyBtn}
              </button>
            )}
          </div>

          {(isLoading || isStreaming || txStatus === "done") && (
            <div className="shrink-0 h-[2px] w-full" style={{ background: "rgba(255,255,255,0.05)" }}>
              <div
                className="h-[2px] transition-opacity duration-300"
                style={{
                  width: `${txProgress}%`,
                  background: txStatus === "done"
                    ? "#10b981"
                    : "var(--primary)",
                }}
              />
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 py-4 scrollbar-hide">
            {txStatus === "error" ? (
              <div
                className="text-[13px] p-3 rounded-xl leading-relaxed"
                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#f87171" }}
              >
                ⚠ {txError}
              </div>
            ) : isLoading ? (
              <div className="flex flex-col gap-3 pt-1">
                {[75, 60, 70, 50, 65].map((w, i) => (
                  <div
                    key={i}
                    className="h-3.5 rounded-md animate-pulse"
                    style={{ width: `${w}%`, background: "rgba(255,255,255,0.05)" }}
                  />
                ))}
              </div>
            ) : vnOutput ? (
              <div
                className="selectable-text text-[14px] leading-[1.9] whitespace-pre-wrap break-words"
                style={{ color: "#d1d1d6", fontFamily: "inherit" }}
              >
                {vnOutput}
                {isStreaming && (
                  <span
                    className="inline-block w-[2px] h-[1em] ml-0.5 align-middle animate-pulse"
                    style={{ background: "#3B82F6", verticalAlign: "middle" }}
                  />
                )}
                {txStatus === "done" && countResidualCJK(vnOutput) > 0 && (
                  <div
                    className="mt-4 flex items-start gap-2 px-3 py-2 rounded-lg text-[12px]"
                    style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", color: "#fcd34d" }}
                  >
                    <AlertCircle size={13} className="mt-0.5 shrink-0" />
                    <span>
                      {S.txResidualWarning(countResidualCJK(vnOutput))}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="h-full flex flex-col items-center justify-center gap-2"
                style={{ color: "var(--muted-foreground)" }}
              >
                <span style={{ fontSize: 36, fontFamily: "serif" }}>翻</span>
                <span className="text-[12px]">{S.txEmptyPlaceholder}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
