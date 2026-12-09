import type { SpendCategory } from "@prisma/client";

export const CAT_LABEL: Record<SpendCategory, string> = {
  PERFORMANCE: "Performance",
  BRANDING: "Branding",
  RETENTION: "Retention",
  UNCATEGORIZED: "Not sorted",
};
