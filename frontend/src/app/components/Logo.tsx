export function LogoIcon({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/favicon-96x96.png"
      alt="chatRAG"
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className="shrink-0 select-none"
      style={{ width: size, height: size, borderRadius: size * 0.32 }}
    />
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 select-none">
      <LogoIcon size={24} />
      <span className="text-[15px] font-semibold tracking-tight" style={{ color: "var(--foreground)" }}>
        chatRAG
      </span>
    </span>
  );
}
