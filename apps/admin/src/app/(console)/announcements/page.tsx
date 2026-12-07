"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Megaphone, MoreHorizontal, Pin, PinOff, Plus, StopCircle, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, Field, Loading, PageHeader, Pill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Chips, FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type Announcement } from "@/lib/api";
import { dateOf, fullName } from "@/lib/format";
import { useCompanies } from "@/lib/queries";
import { useAuth } from "@/providers/auth";

type View = "live" | "ended" | "all";

export default function AnnouncementsPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const isHr = can("super_admin", "hr_admin");
  const list = useQuery({ queryKey: ["announcements"], queryFn: api.announcements });
  const stats = useQuery({ queryKey: ["announcement-stats"], queryFn: api.announcementStats, enabled: isHr });
  const [view, setView] = useState<View>("live");
  const [composing, setComposing] = useState(false);
  const { run } = useRpc();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["announcements"] }), qc.invalidateQueries({ queryKey: ["announcement-stats"] })]);

  const [now] = useState(() => Date.now());
  const isLive = (a: Announcement) => !a.expires_at || new Date(a.expires_at).getTime() > now;
  const statFor = useMemo(() => new Map((stats.data ?? []).map((s) => [s.announcement_id, s])), [stats.data]);
  const rows = (list.data ?? [])
    .filter((a) => (view === "all" ? true : view === "live" ? isLive(a) : !isLive(a)))
    .sort((a, b) => Number(b.pinned && isLive(b)) - Number(a.pinned && isLive(a)) || b.published_at.localeCompare(a.published_at));

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Announcements"
        description="News for staff. Each one goes to the app and as a phone notification."
        actions={
          isHr ? (
            <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setComposing(true)}>
              <Plus className="size-4" />
              New announcement
            </Button>
          ) : null
        }
      />
      <Chips
        label="Filter announcements"
        value={view}
        onChange={setView}
        items={[
          { v: "live", label: "Live", n: (list.data ?? []).filter(isLive).length },
          { v: "ended", label: "Ended", n: (list.data ?? []).filter((a) => !isLive(a)).length },
          { v: "all", label: "All", n: list.data?.length ?? 0 },
        ]}
      />
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorState message="Could not load announcements." onRetry={() => list.refetch()} />
      ) : rows.length === 0 ? (
        <div className="surface">
          <EmptyState title={view === "ended" ? "Nothing has ended" : "No announcements yet"} body="Post office closures, events and policy updates here." />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((a) => {
            const s = statFor.get(a.id);
            const pct = s && s.audience ? Math.round((s.reads / s.audience) * 100) : null;
            const live = isLive(a);
            return (
              <article key={a.id} className="surface flex gap-4 p-5">
                <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Megaphone className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{a.title}</h3>
                    {a.pinned && live ? (
                      <Pill tone="info">
                        <Pin className="size-3" />
                        Pinned
                      </Pill>
                    ) : null}
                    {!live ? <Pill>Ended</Pill> : null}
                    <Pill tone="neutral">{a.company ? a.company.name : "Whole group"}</Pill>
                  </div>
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{a.body}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {dateOf(a.published_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                      {a.author ? ` by ${fullName(a.author)}` : ""}
                    </span>
                    {a.expires_at ? <span>{live ? "Ends" : "Ended"} {dateOf(a.expires_at, { day: "numeric", month: "short" })}</span> : null}
                    {s ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Eye className="size-3.5" />
                        Opened by {s.reads} of {s.audience}
                        {pct !== null ? (
                          <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                </div>
                {isHr ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Options for ${a.title}`}>
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {live ? (
                        <>
                          <DropdownMenuItem onSelect={() => run(() => api.updateAnnouncement(a.id, !a.pinned), { after: refresh, success: a.pinned ? "Unpinned." : "Pinned to the top." })}>
                            {a.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                            {a.pinned ? "Unpin" : "Pin to top"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => run(() => api.updateAnnouncement(a.id, false, true), { after: refresh, success: "Ended. Staff no longer see it." })}>
                            <StopCircle className="size-4" />
                            End now
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      ) : null}
                      <DropdownMenuItem
                        className="text-danger focus:text-danger"
                        onSelect={() => {
                          if (window.confirm(`Delete "${a.title}"? Unread notifications for it are removed too.`)) void run(() => api.deleteAnnouncement(a.id), { after: refresh, success: "Deleted." });
                        }}
                      >
                        <Trash2 className="size-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      {composing ? <Composer onClose={() => setComposing(false)} onSaved={refresh} /> : null}
    </div>
  );
}

function Composer({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const companies = useCompanies();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [company, setCompany] = useState("");
  const [pinned, setPinned] = useState(false);
  const [ends, setEnds] = useState("");

  async function post() {
    if (title.trim().length < 3 || !body.trim()) return toast.error("Add a title and a message.");
    const res = await run(
      () => api.postAnnouncement({ title: title.trim(), body: body.trim(), company: company || null, pinned, expiresAt: ends ? new Date(`${ends}T23:59:00+01:00`).toISOString() : null }),
      { after: onSaved, success: "Posted. Staff are being notified." },
    );
    if (res.ok) onClose();
  }

  const audience = company ? companies.data?.find((c) => c.id === company)?.name : "everyone in the group";

  return (
    <FormDialog open onClose={onClose} title="New announcement" description={`Goes to ${audience} who use the app, with a phone notification.`} submitLabel="Post now" onSubmit={post} busy={busy} wide>
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="e.g. Office closes at 2pm on Friday" />
      </Field>
      <Field label="Message" hint={`${body.length} / 5000. The first line shows in the notification.`}>
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={5000} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Who sees it">
          <OptionSelect value={company} onChange={setCompany} noneLabel="Whole group" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Ends (optional)" hint="It disappears from the app after this day.">
          <Input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} min={new Date().toISOString().slice(0, 10)} />
        </Field>
      </div>
      <div className="flex items-center justify-between rounded-[12px] border border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Pin to the top</p>
          <p className="text-xs text-muted-foreground">Stays above newer announcements until unpinned.</p>
        </div>
        <Switch checked={pinned} onCheckedChange={setPinned} aria-label="Pin to the top" />
      </div>
    </FormDialog>
  );
}
