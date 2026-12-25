import { BarChart3, BookOpen, Database, Shield } from "lucide-react";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { type Suggestion } from "../types";
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "../usePrefersReducedMotion";

export const SUGGESTION_ICONS = [BarChart3, BookOpen, Shield, Database];

export function useTypewriter(phrases: string[], speed = 60, pause = 3200) {
  const [displayed, setDisplayed] = useState("");
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = phrases[phraseIdx] || "";
    if (!current) return;
    if (!deleting) {
      if (charIdx < current.length) {
        const t = setTimeout(() => setCharIdx((c) => c + 1), speed);
        setDisplayed(current.slice(0, charIdx + 1));
        return () => clearTimeout(t);
      } else {
        const t = setTimeout(() => setDeleting(true), pause);
        return () => clearTimeout(t);
      }
    } else {
      if (charIdx > 0) {
        const t = setTimeout(() => setCharIdx((c) => c - 1), speed / 2);
        setDisplayed(current.slice(0, charIdx - 1));
        return () => clearTimeout(t);
      } else {
        setDeleting(false);
        setPhraseIdx((p) => (p + 1) % phrases.length);
      }
    }
  }, [charIdx, deleting, phraseIdx, phrases, speed, pause]);

  return displayed;
}

export function TypewriterSubtitle({ uiLang }: { uiLang: Lang }) {
  const reduced = usePrefersReducedMotion();
  const phrases = UI_STRINGS[uiLang].typewriterPhrases as unknown as string[];
  const text = useTypewriter(reduced ? [UI_STRINGS[uiLang].emptyStateTitle] : phrases);
  return (
    <p
      className="font-semibold tracking-tight text-center select-none"
      style={{
        fontSize: "1.5rem",
        lineHeight: 1.3,
        minHeight: "1.4em",
        textAlign: "center",
        color: "var(--foreground)",
      }}
    >
      {reduced ? UI_STRINGS[uiLang].emptyStateTitle : text}
      {!reduced && (
        <span
          className="inline-block w-[2px] ml-1 align-middle"
          style={{ height: "0.95em", background: "var(--primary)" }}
        />
      )}
    </p>
  );
}

export function EmptyState({ onSuggestion, suggestions, loadingSuggestions, uiLang }: {
  onSuggestion: (text: string) => void;
  suggestions: Suggestion[];
  loadingSuggestions: boolean;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  return (
    <div className="min-h-full flex flex-col items-center justify-center gap-8 px-6 pt-6 pb-14">
      <div className="w-full max-w-2xl flex items-center justify-center" style={{ minHeight: 64 }}>
        <TypewriterSubtitle uiLang={uiLang} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-xl">
        {loadingSuggestions
          ? [...Array(4)].map((_, i) => (
              <div key={i} className="flex flex-col gap-3 p-4" style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
                <div className="w-7 h-7" style={{ background: "rgba(59,130,246,0.12)", borderRadius: "var(--radius-control)" }} />
                <div className="h-2.5 w-3/4" style={{ background: "rgba(255,255,255,0.10)", borderRadius: "var(--radius-control)" }} />
                <div className="h-2 w-1/2" style={{ background: "rgba(255,255,255,0.06)", borderRadius: "var(--radius-control)" }} />
              </div>
            ))
          : suggestions.length === 0
            ? (
              <p className="col-span-full text-center text-[13px]" style={{ color: "var(--muted-foreground)" }}>{S.emptyKbHint}</p>
            )
          : suggestions.map((s, i) => {
              const Icon = SUGGESTION_ICONS[i % SUGGESTION_ICONS.length];
              return (
                <button
                  key={i}
                  onClick={() => onSuggestion(s.title)}
                  className="ui-row group flex flex-col gap-2 p-4 text-left"
                  style={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-card)",
                  }}
                >
                  <div
                    className="w-7 h-7 flex items-center justify-center"
                    style={{ background: "rgba(59,130,246,0.1)", color: "var(--primary)", borderRadius: "var(--radius-control)" }}
                  >
                    <Icon size={14} />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium" style={{ color: "var(--foreground)" }}>{s.title}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: "var(--muted-foreground)" }}>{s.subtitle}</p>
                  </div>
                </button>
              );
            })}
      </div>
    </div>
  );
}
