import { cn } from "@/lib/utils";

export function CompassMark({
  className,
  size = 30,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <circle cx="16" cy="16" r="14.5" stroke="currentColor" strokeOpacity="0.22" />
      <circle cx="16" cy="16" r="10.5" stroke="currentColor" strokeOpacity="0.12" />
      <path
        d="M16 5.5 18.35 13.65 26.5 16l-8.15 2.35L16 26.5l-2.35-8.15L5.5 16l8.15-2.35L16 5.5Z"
        fill="currentColor"
      />
      <path d="M16 13.2 17.35 16 16 18.8 14.65 16 16 13.2Z" fill="var(--sidebar)" fillOpacity="0.34" />
    </svg>
  );
}

export function BrandLockup({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="flex size-9 items-center justify-center rounded-[13px] border border-white/12 bg-white/8 text-[#d7f1e2] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
        <CompassMark size={22} />
      </div>
      <div className="leading-none">
        <div className="text-[14px] font-semibold tracking-[-0.02em] text-sidebar-foreground">
          Dividend Compass
        </div>
        <div className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.18em] text-sidebar-muted">
          Private portfolio
        </div>
      </div>
    </div>
  );
}
