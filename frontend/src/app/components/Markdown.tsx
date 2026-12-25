import { BookOpen, ChevronRight, Database, FileText } from "lucide-react";
import { type Source } from "../types";

export const BULLET_KV_RE = /^[-*]\s+([^:：]+)[:：]\s*(.+)$/;

export function tryConvertListToTable(text: string, colItem: string, colContent: string): string {
  if (text.includes("|")) return text;
  const lines = text.split("\n");
  const items: { label: string; value: string }[] = [];
  let start = -1;
  let end = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(BULLET_KV_RE);
    if (m) {
      if (start === -1) start = i;
      end = i;
      items.push({ label: m[1].trim(), value: m[2].trim() });
    } else if (start !== -1) {
      break;
    }
  }
  if (items.length < 3) return text;
  const table = [
    `| ${colItem} | ${colContent} |`,
    "|---|---|",
    ...items.map((it) => `| ${it.label} | ${it.value} |`),
  ];
  return [...lines.slice(0, start), ...table, ...lines.slice(end + 1)].join("\n");
}

// ── Sub-components ─────────────────────────────────────────────────────────

export function SourceIcon({ type }: { type: Source["type"] }) {
  if (type === "pdf") return <FileText size={11} className="shrink-0" />;
  if (type === "database") return <Database size={11} className="shrink-0" />;
  return <BookOpen size={11} className="shrink-0" />;
}

export function sourceNumber(sources: Source[], source: Source): number {
  return source.number ?? sources.indexOf(source) + 1;
}

export function matchColor(value: number): string {
  return value >= 75 ? "#10b981" : value >= 55 ? "#f59e0b" : "#ef4444";
}

export function ConfidenceDot({ value }: { value: number }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: matchColor(value) }}
      title={`${value}%`}
    />
  );
}

export function SourceChip({
  source,
  onClick,
  active,
  id,
  number,
}: {
  source: Source;
  onClick: () => void;
  active: boolean;
  id?: string;
  number?: number;
}) {
  return (
    <button
      id={id}
      onClick={onClick}
      className="ui-chip group flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
      style={{
        background: active
          ? "rgba(59,130,246,0.15)"
          : "var(--card)",
        border: active
          ? "1px solid rgba(59,130,246,0.4)"
          : "1px solid var(--border)",
        color: active ? "var(--foreground)" : "var(--muted-foreground)",
        borderRadius: "var(--radius-control)",
      }}
    >
      {number !== undefined && (
        <span
          className="inline-flex items-center justify-center shrink-0 rounded text-[10px] font-semibold"
          style={{ minWidth: 14, height: 14, background: "rgba(59,130,246,0.18)", border: "1px solid rgba(59,130,246,0.35)", color: "#93c5fd" }}
        >
          {number}
        </span>
      )}
      <ConfidenceDot value={source.confidence} />
      <SourceIcon type={source.type} />
      <span className="max-w-[140px] truncate">{source.title}</span>
      <ChevronRight
        size={10}
        className="shrink-0 opacity-40 transition-transform duration-200 group-hover:translate-x-0.5"
      />
    </button>
  );
}

export function renderLatex(tex: string, display: boolean): string {
  try {
    if (window.katex) {
      return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
    }
  } catch { /* noop */ }
  return display ? `$$${tex}$$` : `$${tex}$`;
}

// Between single dollar signs is math only if no space touches them inside and no digit follows
// the closing one, so "$45 at home and $70 abroad" stays two amounts of money.
export const INLINE_SPLIT_RE = /(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]*?[^$\s]\$(?!\d)|\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;

export function InlineContent({ text, sources, onSourceClick }: {
  text: string;
  sources?: Source[];
  onSourceClick: (s: Source) => void;
}) {
  const parts = text.split(INLINE_SPLIT_RE);

  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (part.startsWith("$$") && part.endsWith("$$"))
          return <span key={i} dangerouslySetInnerHTML={{ __html: renderLatex(part.slice(2, -2), true) }} />;
        if (part.startsWith("$") && part.endsWith("$") && part.length > 2)
          return <span key={i} dangerouslySetInnerHTML={{ __html: renderLatex(part.slice(1, -1), false) }} />;
        const cm = part.match(/^\[(\d+)\]$/);
        if (cm) {
          const n = parseInt(cm[1], 10);
          const src = sources?.find((x) => sourceNumber(sources, x) === n);
          if (src) {
            return (
              <button key={i} type="button" onClick={() => onSourceClick(src)} title={src.title}
                data-citation={n}
                aria-label={src.title}
                className="ui-chip inline-flex items-center justify-center mx-0.5 px-1.5 text-[10px] font-semibold"
                style={{ background: "rgba(59,130,246,0.18)", border: "1px solid rgba(59,130,246,0.35)", color: "var(--foreground)", verticalAlign: "middle", lineHeight: "1.4", borderRadius: "var(--radius-control)" }}>
                {part}
              </button>
            );
          }
          return <span key={i}>{part}</span>;
        }
        if (part.startsWith("**") && part.endsWith("**"))
          return <strong key={i} style={{ color: "#F5F5F7", fontWeight: 600 }}>{part.slice(2, -2)}</strong>;
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2)
          return <em key={i} style={{ fontStyle: "italic", color: "#d1d1d6" }}>{part.slice(1, -1)}</em>;
        if (part.startsWith("`") && part.endsWith("`"))
          return <code key={i} className="px-1 py-0.5 rounded text-[12px] font-mono"
            style={{ background: "rgba(255,255,255,0.08)", color: "#a5f3fc" }}>{part.slice(1, -1)}</code>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export const _KEYWORDS: Record<string, RegExp> = {
  python: /\b(def|class|return|if|elif|else|import|from|as|for|while|in|not|and|or|None|True|False|with|try|except|finally|raise|lambda|yield|pass|break|continue|self|async|await)\b/g,
  py: /\b(def|class|return|if|elif|else|import|from|as|for|while|in|not|and|or|None|True|False|with|try|except|finally|raise|lambda|yield|pass|break|continue|self|async|await)\b/g,
  js: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw)\b/g,
  ts: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw|interface|type|enum|public|private|protected|readonly)\b/g,
  typescript: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw|interface|type|enum|public|private|protected|readonly)\b/g,
  sql: /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|AS|AND|OR|NOT|NULL|IS|IN|LIKE|BETWEEN|DISTINCT|UNION|HAVING|CASE|WHEN|THEN|END)\b/gi,
  bash: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|echo|export|local|read|cd|ls|grep|sed|awk|cat|sudo)\b/g,
  sh: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|echo|export|local|read|cd|ls|grep|sed|awk|cat|sudo)\b/g,
  json: /\b(true|false|null)\b/g,
};

export function highlightCode(src: string, lang: string): React.ReactNode {
  const kw = _KEYWORDS[lang?.toLowerCase()];
  if (!kw) return src;
  const TOKEN = /(\/\/.*$|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b)/gm;
  const out: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(src))) {
    if (match.index > last) {
      const seg = src.slice(last, match.index);
      const parts = seg.split(kw);
      parts.forEach((p, idx) => {
        if (idx % 2 === 0) out.push(p);
        else out.push(<span key={`kw-${last}-${idx}`} style={{ color: "#c084fc" }}>{p}</span>);
      });
    }
    const m0 = match[0];
    if (m0.startsWith("//") || m0.startsWith("#") || m0.startsWith("/*")) {
      out.push(<span key={`cm-${match.index}`} style={{ color: "#6b7280" }}>{m0}</span>);
    } else if (m0.startsWith('"') || m0.startsWith("'") || m0.startsWith("`")) {
      out.push(<span key={`st-${match.index}`} style={{ color: "#86efac" }}>{m0}</span>);
    } else {
      out.push(<span key={`nm-${match.index}`} style={{ color: "#fbbf24" }}>{m0}</span>);
    }
    last = match.index + m0.length;
  }
  if (last < src.length) {
    const seg = src.slice(last);
    const parts = seg.split(kw);
    parts.forEach((p, idx) => {
      if (idx % 2 === 0) out.push(p);
      else out.push(<span key={`kw-end-${idx}`} style={{ color: "#c084fc" }}>{p}</span>);
    });
  }
  return out;
}

export function MarkdownRenderer({ content, sources, onSourceClick }: {
  content: string;
  sources?: Source[];
  onSourceClick: (s: Source) => void;
}) {
  const ic = (text: string) => <InlineContent text={text} sources={sources} onSourceClick={onSourceClick} />;
  const lines = content.split("\n");
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];

    if (raw.trimStart().startsWith("```")) {
      const lang = raw.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) { codeLines.push(lines[i]); i++; }
      i++;
      nodes.push(
        <div key={`cb-${i}`} className="my-3 rounded-xl overflow-hidden" style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.08)" }}>
          {lang && <div className="px-3 py-1 text-[10px] font-mono border-b" style={{ color: "#86868B", borderColor: "rgba(255,255,255,0.06)" }}>{lang}</div>}
          <pre className="px-4 py-3 overflow-x-auto text-[12px] font-mono leading-relaxed m-0" style={{ color: "#e5e7eb" }}><code>{highlightCode(codeLines.join("\n"), lang)}</code></pre>
        </div>
      );
      continue;
    }

    if (raw.trim() === "$$") {
      const texLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "$$") { texLines.push(lines[i]); i++; }
      i++;
      nodes.push(<div key={`dl-${i}`} className="my-3 overflow-x-auto text-center" dangerouslySetInnerHTML={{ __html: renderLatex(texLines.join("\n"), true) }} />);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(raw.trim())) {
      nodes.push(<hr key={`hr-${i}`} style={{ borderColor: "rgba(255,255,255,0.08)", margin: "12px 0" }} />);
      i++; continue;
    }

    const hm = raw.match(/^(#{1,3})\s+(.+)/);
    if (hm) {
      const lvl = hm[1].length;
      const sz = ["text-base", "text-[13px]", "text-[12px]"][lvl - 1];
      const mt = ["mt-5 mb-2", "mt-4 mb-1.5", "mt-3 mb-1"][lvl - 1];
      nodes.push(<p key={`h-${i}`} className={`font-semibold ${sz} ${mt} first:mt-0`} style={{ color: "#F5F5F7" }}>{ic(hm[2])}</p>);
      i++; continue;
    }

    if (raw.startsWith("> ")) {
      nodes.push(
        <div key={`bq-${i}`} className="my-2 pl-3 py-0.5" style={{ borderLeft: "3px solid var(--primary)" }}>
          <span className="text-sm italic" style={{ color: "#a3a3a3" }}>{ic(raw.slice(2))}</span>
        </div>
      );
      i++; continue;
    }

    if (/^\s*[-*]\s/.test(raw)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*]\s+/, "")); i++; }
      nodes.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1" style={{ paddingLeft: "1rem" }}>
          {items.map((item, j) => (
            <li key={j} className="flex gap-2 text-sm leading-relaxed">
              <span style={{ color: "#3B82F6", flexShrink: 0, marginTop: "0.35em", fontSize: "0.45em" }}>●</span>
              <span style={{ color: "#d1d1d6" }}>{ic(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s/.test(raw)) {
      const items: string[] = [];
      let start = 1;
      const sm = raw.match(/^(\d+)\./);
      if (sm) start = parseInt(sm[1]);
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) { items.push(lines[i].replace(/^\d+\.\s+/, "")); i++; }
      nodes.push(
        <ol key={`ol-${i}`} className="my-2 space-y-1" style={{ paddingLeft: "0.5rem", listStyleType: "none" }}>
          {items.map((item, j) => (
            <li key={j} className="flex gap-2 text-sm leading-relaxed">
              <span style={{ color: "#3B82F6", flexShrink: 0, minWidth: "1.4em", fontVariantNumeric: "tabular-nums" }}>{start + j}.</span>
              <span style={{ color: "#d1d1d6" }}>{ic(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const sepRow = /^\|?[\s\-:]+\|[\s\-:|]+\|?\s*$/;
    let look = i + 1;
    while (look < lines.length && lines[look].trim() === "") look++;
    if (raw.includes("|") && look < lines.length && sepRow.test(lines[look])) {
      const rows: string[][] = [];
      const pushRow = (line: string) => {
        rows.push(line.split("|").map((c) => c.trim()).filter((_, ci, a) => ci > 0 && ci < a.length - 1));
      };
      pushRow(raw);
      i = look + 1;
      while (i < lines.length) {
        const ln = lines[i];
        if (ln.trim() === "") { i++; continue; }
        if (!ln.includes("|")) break;
        if (sepRow.test(ln)) { i++; continue; }
        pushRow(ln);
        i++;
      }
      const [head, ...body] = rows;
      nodes.push(
        <div key={`tbl-${i}`} className="table-scroll my-3" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
          <table className="w-full text-[12px]" style={{ borderCollapse: "collapse" }}>
            {head && <thead><tr style={{ background: "rgba(59,130,246,0.08)" }}>
              {head.map((c, ci) => <th key={ci} className="px-3 py-2 text-left font-semibold" style={{ color: "#93c5fd", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{ic(c)}</th>)}
            </tr></thead>}
            <tbody>{body.map((row, ri) => (
              <tr key={ri} style={{ background: ri % 2 ? "rgba(255,255,255,0.02)" : "transparent" }}>
                {row.map((c, ci) => <td key={ci} className="px-3 py-2" style={{ color: "#d1d1d6", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>{ic(c)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      );
      continue;
    }

    if (raw.trim() === "") { nodes.push(<div key={`sp-${i}`} className="h-2" />); i++; continue; }

    nodes.push(<p key={`p-${i}`} className="mb-0 leading-[1.7]" style={{ color: "#d1d1d6" }}>{ic(raw)}</p>);
    i++;
  }

  return <>{nodes}</>;
}
