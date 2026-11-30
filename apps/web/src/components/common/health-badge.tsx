import { CircleAlert, CircleCheck, CircleHelp, OctagonAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn, healthLabel, healthTone } from "@/lib/utils";

const config = {
  healthy: {
    icon: CircleCheck,
    variant: "healthy" as const,
  },
  watch: {
    icon: CircleAlert,
    variant: "watch" as const,
  },
  danger: {
    icon: OctagonAlert,
    variant: "danger" as const,
  },
  unknown: {
    icon: CircleHelp,
    variant: "neutral" as const,
  },
};

export function HealthBadge({
  status,
  score,
  className,
  compact = false,
}: {
  status: string;
  score?: number | null;
  className?: string;
  compact?: boolean;
}) {
  const tone = healthTone(status);
  const { icon: Icon, variant } = config[tone];
  return (
    <Badge variant={variant} className={cn("gap-1.5", className)}>
      <Icon />
      <span>{healthLabel(status)}</span>
      {!compact && score !== null && score !== undefined ? (
        <span className="numeric opacity-70">{score}</span>
      ) : null}
    </Badge>
  );
}
