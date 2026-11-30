"use client";

import {
  BookMarked,
  CalendarDays,
  LoaderCircle,
  Pencil,
  Pin,
  Plus,
  Tags,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, errorMessage, type JournalEntry, type PinnedFact } from "@/lib/api";
import { formatDate } from "@/lib/utils";

function splitTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export function JournalPanel({
  entries,
  onChanged,
}: {
  entries: JournalEntry[];
  onChanged: () => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JournalEntry | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);

  function openCreate() {
    setEditing(null);
    setTitle("");
    setBody("");
    setDate(new Date().toISOString().slice(0, 10));
    setTags("");
    setDialogOpen(true);
  }

  function openEdit(entry: JournalEntry) {
    setEditing(entry);
    setTitle(entry.title);
    setBody(entry.body);
    setDate(entry.date);
    setTags(entry.tags.join(", "));
    setDialogOpen(true);
  }

  async function save() {
    if (!title.trim()) {
      toast.error("Give the entry a title.");
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api.updateJournal(editing.id, {
          title: title.trim(),
          body,
          date,
          tags: splitTags(tags),
        });
        toast.success("Journal entry updated");
      } else {
        await api.createJournal({
          title: title.trim(),
          body,
          date,
          tags: splitTags(tags),
        });
        toast.success("Decision recorded");
      }
      setDialogOpen(false);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deleteJournal(deleteTarget.id);
      toast.success("Journal entry deleted");
      setDeleteTarget(null);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookMarked className="size-3.5 text-accent" />
            <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
              Decision journal
            </h2>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">
            Your own words. The assistant can retrieve these notes locally when relevant.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={openCreate}>
          <Plus /> Entry
        </Button>
      </div>

      <div className="mt-4">
        {entries.length ? (
          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {entries.map((entry) => (
              <article
                key={entry.id}
                className="group rounded-xl border border-border/75 bg-surface/45 px-3.5 py-3 transition-colors hover:border-border-strong hover:bg-surface"
              >
                <div className="flex items-start gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex items-center gap-1 text-[9px] text-muted-2">
                        <CalendarDays className="size-2.5" />
                        {formatDate(entry.date, { day: "2-digit", month: "short", year: "numeric" })}
                      </span>
                      {entry.linked_suggestion_id ? (
                        <span className="text-[8.5px] text-muted-2">
                          linked plan #{entry.linked_suggestion_id}
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1 text-[12px] font-medium leading-snug text-foreground">
                      {entry.title}
                    </h3>
                    {entry.body ? (
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[10px] leading-relaxed text-muted">
                        {entry.body}
                      </p>
                    ) : null}
                    {entry.tags.length ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        <Tags className="size-2.5 text-muted-2" />
                        {entry.tags.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-border bg-card px-1.5 py-0.5 text-[8px] text-muted"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <Button
                      variant="ghost"
                      size="iconSm"
                      className="size-7"
                      onClick={() => openEdit(entry)}
                      aria-label={`Edit ${entry.title}`}
                    >
                      <Pencil className="size-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      className="size-7 text-muted-2 hover:text-danger"
                      onClick={() => setDeleteTarget(entry)}
                      aria-label={`Delete ${entry.title}`}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-surface/30 px-4 py-8 text-center">
            <p className="text-[11px] font-medium text-foreground-soft">No decisions recorded yet</p>
            <p className="mt-1 text-[9.5px] leading-relaxed text-muted">
              Write down why you acted — or chose not to. It becomes searchable context later.
            </p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={openCreate}>
              <Plus /> First entry
            </Button>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{editing ? "Edit journal entry" : "Record a decision"}</DialogTitle>
          <DialogDescription>
            Plain language is enough. This is private local context, not a filing.
          </DialogDescription>
          <div className="mt-5 space-y-3">
            <Field label="Title" htmlFor="journal-title">
              <Input
                id="journal-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={240}
                placeholder="Why I kept the position despite the warning"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date" htmlFor="journal-date">
                <Input
                  id="journal-date"
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </Field>
              <Field label="Tags" htmlFor="journal-tags" hint="Comma-separated">
                <Input
                  id="journal-tags"
                  value={tags}
                  onChange={(event) => setTags(event.target.value)}
                  placeholder="risk, concentration"
                />
              </Field>
            </div>
            <Field label="What happened and why" htmlFor="journal-body">
              <Textarea
                id="journal-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                className="min-h-36"
                maxLength={20000}
                placeholder="The facts, the alternative I rejected, and what would change my mind…"
              />
            </Field>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost" type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => void save()} disabled={busy}>
              {busy ? <LoaderCircle className="animate-spin" /> : null}
              {editing ? "Save changes" : "Save entry"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => (!open ? setDeleteTarget(null) : null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>Delete this journal entry?</DialogTitle>
          <DialogDescription>
            “{deleteTarget?.title}” will be removed from local history and assistant retrieval.
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={busy}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function PinnedFactsPanel({
  facts,
  onChanged,
}: {
  facts: PinnedFact[];
  onChanged: () => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<PinnedFact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PinnedFact | null>(null);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  function openCreate() {
    setEditing(null);
    setKey("");
    setValue("");
    setDialogOpen(true);
  }

  function openEdit(fact: PinnedFact) {
    setEditing(fact);
    setKey(fact.key);
    setValue(fact.value);
    setDialogOpen(true);
  }

  async function save() {
    if (!key.trim() || !value.trim()) {
      toast.error("Both a label and a rule are required.");
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api.updatePinnedFact(editing.id, { key: key.trim(), value: value.trim() });
        toast.success("Pinned rule updated");
      } else {
        await api.createPinnedFact({ key: key.trim(), value: value.trim() });
        toast.success("Rule pinned");
      }
      setDialogOpen(false);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deletePinnedFact(deleteTarget.id);
      toast.success("Pinned rule removed");
      setDeleteTarget(null);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Pin className="size-3.5 text-accent" />
            <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
              Pinned rules
            </h2>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">
            Standing instructions the assistant should apply — and challenge when you drift.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={openCreate}>
          <Plus /> Rule
        </Button>
      </div>

      <div className="mt-4 space-y-2">
        {facts.length ? (
          facts.map((fact) => (
            <article
              key={fact.id}
              className="group rounded-xl border border-border/75 bg-surface/45 px-3.5 py-3"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                    {fact.key.replaceAll("_", " ")}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-foreground-soft">
                    {fact.value}
                  </p>
                </div>
                <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <Button
                    variant="ghost"
                    size="iconSm"
                    className="size-7"
                    onClick={() => openEdit(fact)}
                    aria-label={`Edit ${fact.key}`}
                  >
                    <Pencil className="size-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    className="size-7 text-muted-2 hover:text-danger"
                    onClick={() => setDeleteTarget(fact)}
                    aria-label={`Delete ${fact.key}`}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-surface/30 px-4 py-8 text-center">
            <p className="text-[11px] font-medium text-foreground-soft">No rules pinned</p>
            <p className="mt-1 text-[9.5px] leading-relaxed text-muted">
              Pin your real concentration cap or income goal; the assistant will refer to it.
            </p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={openCreate}>
              <Plus /> First rule
            </Button>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogTitle>{editing ? "Edit pinned rule" : "Pin a standing rule"}</DialogTitle>
          <DialogDescription>
            Keep it specific and behavioural. This is user-authored context, not a setting the app
            enforces automatically.
          </DialogDescription>
          <div className="mt-5 space-y-3">
            <Field label="Label" htmlFor="fact-key">
              <Input
                id="fact-key"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                maxLength={120}
                placeholder="concentration_rule"
              />
            </Field>
            <Field label="Rule" htmlFor="fact-value">
              <Textarea
                id="fact-value"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                maxLength={2000}
                className="min-h-28"
                placeholder="I want no more than 25% in one company and at least 8 holdings over time."
              />
            </Field>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost" type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => void save()} disabled={busy}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Pin />}
              {editing ? "Save rule" : "Pin rule"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : null)}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Remove this pinned rule?</DialogTitle>
          <DialogDescription>
            “{deleteTarget?.key.replaceAll("_", " ")}” will stop being included in assistant
            context.
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={busy}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
