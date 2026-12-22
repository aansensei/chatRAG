import { Image as ImageIcon, X } from "lucide-react";
import type { ChatImageDraft, ChatImageMarker } from "../chatImages";

type StripImage = ChatImageMarker & { previewUrl?: string };

export function ChatImageStrip({
  images,
  onRemove,
  removeLabel,
  attachedLabel,
  missingPreviewLabel,
}: {
  images: StripImage[];
  onRemove?: (id: string) => void;
  removeLabel: string;
  attachedLabel: string;
  missingPreviewLabel: string;
}) {
  if (!images.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {images.map((img) => (
        <div
          key={img.id || img.name}
          className="relative overflow-hidden"
          style={{
            width: 72,
            height: 72,
            borderRadius: "var(--radius-control)",
            border: "1px solid var(--border)",
            background: "var(--card)",
          }}
        >
          {img.previewUrl ? (
            <img
              src={img.previewUrl}
              alt={img.name || attachedLabel}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-1">
              <ImageIcon size={16} style={{ color: "var(--muted-foreground)" }} />
              <span className="text-[9px] text-center leading-tight" style={{ color: "var(--muted-foreground)" }}>
                {img.name || missingPreviewLabel}
              </span>
            </div>
          )}
          {onRemove && (
            <button
              type="button"
              className="ui-icon-btn absolute top-0.5 right-0.5 w-5 h-5"
              aria-label={removeLabel}
              title={removeLabel}
              onClick={() => onRemove(img.id)}
              style={{ background: "rgba(18,18,20,0.82)", color: "var(--foreground)" }}
            >
              <X size={11} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function draftPreview(img: ChatImageDraft | ChatImageMarker, memory: Record<string, string>): StripImage {
  const previewUrl = "previewUrl" in img && img.previewUrl ? img.previewUrl : memory[img.id];
  return { id: img.id, name: img.name, mime_type: img.mime_type, previewUrl };
}
