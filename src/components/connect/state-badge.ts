import type { HubPlatformStatus } from "@/server/connect/status";

export function stateBadge(s: HubPlatformStatus["state"]): { tone: "neutral" | "success" | "warning" | "danger"; label: string } {
  switch (s) {
    case "connected": return { tone: "success", label: "Connected" };
    case "needs_reconnect": return { tone: "warning", label: "Needs reconnect" };
    case "demo": return { tone: "warning", label: "Sample data" };
    case "error": return { tone: "danger", label: "Problem" };
    default: return { tone: "neutral", label: "Not connected" };
  }
}
