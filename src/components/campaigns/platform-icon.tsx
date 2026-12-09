/** Simple inline glyphs for the two ad platforms (no external assets). */
export function PlatformIcon({ platform, size = 16 }: { platform: "META" | "GOOGLE"; size?: number }) {
  const label = platform === "META" ? "Meta" : "Google";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label} className="shrink-0">
      {platform === "META" ? (
        <path d="M4 16c0-5 2.5-9 5-9 2.2 0 3.3 2.4 5 5.5S17.5 17 19.5 17" fill="none" stroke="hsl(var(--accent))" strokeWidth="2.6" strokeLinecap="round" />
      ) : (
        <>
          <circle cx="12" cy="12" r="8" fill="none" stroke="hsl(var(--warning))" strokeWidth="3" strokeDasharray="30 100" />
          <circle cx="12" cy="12" r="8" fill="none" stroke="hsl(var(--success))" strokeWidth="3" strokeDasharray="20 100" strokeDashoffset="-30" />
          <circle cx="12" cy="12" r="8" fill="none" stroke="hsl(var(--danger))" strokeWidth="3" strokeDasharray="20 100" strokeDashoffset="-50" />
          <path d="M12 12h8" stroke="hsl(var(--accent))" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
