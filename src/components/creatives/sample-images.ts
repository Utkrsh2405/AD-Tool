/** Draws a few simple placeholder creatives in the browser so people can try the tool without their own files. */
const SAMPLES: { name: string; w: number; h: number; from: string; to: string; label: string }[] = [
  { name: "Sample - Festive square", w: 1080, h: 1080, from: "#7c3aed", to: "#db2777", label: "Festive Sale" },
  { name: "Sample - Festive landscape", w: 1200, h: 628, from: "#0ea5e9", to: "#7c3aed", label: "Festive Sale" },
  { name: "Sample - New arrivals story", w: 1080, h: 1920, from: "#f59e0b", to: "#ef4444", label: "New Arrivals" },
];

export async function makeSampleImages(): Promise<File[]> {
  const files: File[] = [];
  for (const s of SAMPLES) {
    const c = document.createElement("canvas");
    c.width = s.w; c.height = s.h;
    const g = c.getContext("2d");
    if (!g) continue;
    const grad = g.createLinearGradient(0, 0, s.w, s.h);
    grad.addColorStop(0, s.from); grad.addColorStop(1, s.to);
    g.fillStyle = grad; g.fillRect(0, 0, s.w, s.h);
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `bold ${Math.round(Math.min(s.w, s.h) / 8)}px sans-serif`;
    g.fillText(s.label, s.w / 2, s.h / 2);
    g.font = `${Math.round(Math.min(s.w, s.h) / 24)}px sans-serif`;
    g.fillText("Sample image (replace with your own)", s.w / 2, s.h / 2 + Math.min(s.w, s.h) / 7);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (blob) files.push(new File([blob], `${s.name}.png`, { type: "image/png" }));
  }
  return files;
}
