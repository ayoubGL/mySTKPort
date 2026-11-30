"use client";

import { Check } from "lucide-react";

import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Candidate } from "@/lib/api";

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <tr className="border-b border-border/70 last:border-b-0">
      <th className="w-36 px-3 py-2.5 text-left text-[9.5px] font-medium uppercase tracking-[0.08em] text-muted-2">
        {label}
      </th>
      {children}
    </tr>
  );
}

export function ComparisonDialog({
  open,
  onOpenChange,
  candidates,
  onWhatIf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: Candidate[];
  onWhatIf: (candidate: Candidate) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogTitle>Side-by-side comparison</DialogTitle>
        <DialogDescription>
          Facts from the same scoring model and cached data. A higher score is not a buy signal.
        </DialogDescription>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-[11px]">
            <thead>
              <tr>
                <th className="w-36" />
                {candidates.map((candidate) => (
                  <th key={candidate.instrument_id} className="px-3 pb-3 text-left">
                    <div className="flex items-start gap-2">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-accent-soft text-[9px] font-semibold text-accent">
                        {candidate.ticker.replace(".OL", "").slice(0, 2)}
                      </span>
                      <div>
                        <div className="text-[12px] font-semibold text-foreground">
                          {candidate.ticker}
                        </div>
                        <div className="mt-0.5 max-w-32 truncate text-[9.5px] font-normal text-muted">
                          {candidate.name}
                        </div>
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Row label="Health">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <HealthBadge
                      status={candidate.health_status}
                      score={candidate.health_score}
                    />
                  </td>
                ))}
              </Row>
              <Row label="Health flags">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <div className="space-y-1">
                      {candidate.health_flags.length ? (
                        candidate.health_flags.slice(0, 2).map((flag) => (
                          <p key={flag} className="text-[9.5px] leading-relaxed text-muted">
                            {flag}
                          </p>
                        ))
                      ) : (
                        <span className="text-[10px] text-muted-2">No flags</span>
                      )}
                    </div>
                  </td>
                ))}
              </Row>
              <Row label="Current yield">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <Percent
                      value={candidate.current_yield}
                      decimals={2}
                      className="font-medium text-foreground-soft"
                    />
                  </td>
                ))}
              </Row>
              <Row label="Income / 1 000 kr">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <Money value={candidate.income_per_1000_nok} decimals={0} />
                  </td>
                ))}
              </Row>
              <Row label="1-year price return">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <Percent value={candidate.one_year_return} signed />
                  </td>
                ))}
              </Row>
              <Row label="Sector">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <Badge variant="outline">{candidate.sector ?? "Unclassified"}</Badge>
                  </td>
                ))}
              </Row>
              <Row label="Country">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5 text-muted">
                    {candidate.country ?? "Unknown"}
                  </td>
                ))}
              </Row>
              <Row label="Portfolio fit">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <p className="text-[9.5px] leading-relaxed text-muted">{candidate.sector_gap}</p>
                  </td>
                ))}
              </Row>
              <Row label="Actions">
                {candidates.map((candidate) => (
                  <td key={candidate.instrument_id} className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onWhatIf(candidate);
                      }}
                      className="focus-ring inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1.5 text-[9.5px] font-medium text-accent hover:bg-accent-soft"
                    >
                      <Check className="size-2.5" />
                      What if +1 000
                    </button>
                  </td>
                ))}
              </Row>
            </tbody>
          </table>
        </div>
        <p className="mt-4 border-t border-border pt-3 text-[9.5px] leading-relaxed text-muted-2">
          Comparison is informational. Metrics use cached prices and may be stale; check data
          status in Settings.
        </p>
      </DialogContent>
    </Dialog>
  );
}
