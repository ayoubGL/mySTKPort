import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("skeleton rounded-lg", className)} {...props} />;
}

export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("surface-card p-6", className)}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-4 h-9 w-44" />
      <Skeleton className="mt-3 h-3 w-32" />
      <Skeleton className="mt-8 h-40 w-full" />
    </div>
  );
}
