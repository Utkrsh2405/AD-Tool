import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading ads">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-8 w-full max-w-xl" />
      {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
    </div>
  );
}
