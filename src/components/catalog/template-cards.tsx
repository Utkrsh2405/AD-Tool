import Link from "next/link";
import { Card } from "@/components/ui/card";
import { describeTree } from "@/lib/productsets";
import type { TemplateOption } from "./types";

/** Server-friendly template picker; each card links to the wizard with the template preselected. */
export function TemplateCards({ templates, limit }: { templates: TemplateOption[]; limit?: number }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {templates.slice(0, limit).map((t) => (
        <li key={t.key}>
          <Link href={`/catalog/new?template=${encodeURIComponent(t.key)}`} className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
            <Card className="h-full transition-all duration-150 hover:-translate-y-0.5 hover:border-accent hover:shadow-md">
              <h3 className="font-medium">{t.name}</h3>
              <p className="mt-1 text-sm text-muted">{t.description}</p>
              <p className="mt-2 text-xs text-muted">{describeTree(t.tree)}</p>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}
