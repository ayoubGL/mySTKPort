"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Target } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import type { Goal } from "@/lib/api";

export function GoalDialog({
  goal,
  trigger,
}: {
  goal?: Goal | null;
  trigger?: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(goal?.name ?? "Monthly dividend income");
  const [targetIncome, setTargetIncome] = useState(goal?.target_monthly_income ?? "1500");
  const [targetYear, setTargetYear] = useState(String(goal?.target_year ?? new Date().getFullYear() + 9));
  const [monthly, setMonthly] = useState(goal?.monthly_contribution ?? "1000");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(goal?.name ?? "Monthly dividend income");
    setTargetIncome(goal?.target_monthly_income ?? "1500");
    setTargetYear(String(goal?.target_year ?? new Date().getFullYear() + 9));
    setMonthly(goal?.monthly_contribution ?? "1000");
    setError(null);
  }, [goal, open]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        target_monthly_income: targetIncome,
        target_year: Number(targetYear),
        monthly_contribution: monthly || null,
        active: true,
      };
      return goal ? api.updateGoal(goal.id, payload) : api.createGoal(payload);
    },
    onSuccess: () => {
      toast.success(goal ? "Goal updated" : "Goal created");
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["projections"] });
      setOpen(false);
    },
    onError: (mutationError) => setError(errorMessage(mutationError)),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="secondary" size="sm">
            <Target /> {goal ? "Edit goal" : "Set a goal"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogTitle>{goal ? "Edit your goal" : "Set an income goal"}</DialogTitle>
        <DialogDescription>
          Goals are motivational targets, not guarantees. Required contributions and
          probabilities are scenarios.
        </DialogDescription>
        <form
          className="mt-5 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            mutation.mutate();
          }}
        >
          <Field label="Goal name" htmlFor="goal-name">
            <Input
              id="goal-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monthly income" htmlFor="goal-income">
              <div className="relative">
                <Input
                  id="goal-income"
                  type="number"
                  min="1"
                  step="50"
                  value={targetIncome}
                  onChange={(event) => setTargetIncome(event.target.value)}
                  className="pr-11"
                  required
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                  NOK
                </span>
              </div>
            </Field>
            <Field label="Target year" htmlFor="goal-year">
              <Input
                id="goal-year"
                type="number"
                min={new Date().getFullYear() + 1}
                max="2100"
                value={targetYear}
                onChange={(event) => setTargetYear(event.target.value)}
                required
              />
            </Field>
          </div>
          <Field
            label="Planned monthly contribution"
            htmlFor="goal-contribution"
            hint="Used to estimate the probability of reaching this goal."
          >
            <div className="relative">
              <Input
                id="goal-contribution"
                type="number"
                min="0"
                step="50"
                value={monthly}
                onChange={(event) => setMonthly(event.target.value)}
                className="pr-11"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                NOK
              </span>
            </div>
          </Field>
          {error ? (
            <div className="rounded-xl border border-danger/20 bg-danger-soft px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Target />}
              {goal ? "Save goal" : "Create goal"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
