import { ChevronDown, ChevronUp, FileText, Globe } from "lucide-react";
import { useState } from "react";

export function WaitingIndicator({
  stepLabel,
  sources,
  readingLabel,
  moreLabel,
  collapseLabel,
}: {
  stepLabel: string;
  sources: string[];
  readingLabel: (name: string) => string;
  moreLabel: (n: number) => string;
  collapseLabel: string;
}) {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const visibleSources = sourcesExpanded ? sources : sources.slice(0, 3);

  return (
    <div className="flex gap-3 mb-8 items-start" role="status" aria-live="polite">
      <div className="w-6 h-6 shrink-0 flex items-center justify-center mt-0.5">
        <span className="wait-dot" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-1.5 pt-0.5 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px]" style={{ color: "var(--muted-foreground)" }}>
            {stepLabel}
          </span>
        </div>
        {sources.length > 0 && (
          <div className="flex flex-col gap-1 ml-0 mt-1">
            {visibleSources.map((f, i) => {
              const isWeb = /^[a-z0-9\-]+\.[a-z]{2,}$/i.test(f) && !f.includes(" ");
              return (
                <div key={`${f}-${i}`} className="flex items-center gap-1.5">
                  {isWeb
                    ? <Globe size={10} style={{ color: "var(--primary)" }} />
                    : <FileText size={10} style={{ color: "var(--primary)" }} />}
                  <span className="text-[11px]" style={{ color: "var(--foreground)" }}>
                    {isWeb ? f : readingLabel(f)}
                  </span>
                </div>
              );
            })}
            {sources.length > 3 && (
              <button
                type="button"
                onClick={() => setSourcesExpanded(!sourcesExpanded)}
                className="ui-icon-btn flex items-center gap-1 mt-1 text-[10px] self-start px-1 py-0.5"
                style={{ color: "var(--muted-foreground)" }}
              >
                {sourcesExpanded ? (
                  <>{collapseLabel} <ChevronUp size={10} /></>
                ) : (
                  <>{moreLabel(sources.length - 3)} <ChevronDown size={10} /></>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
