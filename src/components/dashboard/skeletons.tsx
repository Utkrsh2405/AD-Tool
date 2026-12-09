const box = "skeleton border border-border";

export function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading your numbers">
      <div className="grid gap-3 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => <div key={i} className={`${box} h-[64px]`} />)}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className={`${box} h-[116px]`} />
        ))}
      </div>
      <div className={`${box} h-[340px]`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`${box} h-64`} />
        <div className={`${box} h-64`} />
      </div>
    </div>
  );
}

export function ExcludedSkeleton() {
  return <span className="skeleton block h-4 w-40" aria-hidden="true" />;
}
