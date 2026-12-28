"use client";

import { useSyncExternalStore } from "react";
import { StatusBadge } from "@/components/badges";
import { ActionStatusSelect } from "@/components/controls";
import { isOverdue, todayIso } from "@/lib/dates";
import type { ActionStatus } from "@/lib/types";

function watchDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 30_000);
  window.addEventListener("focus", refresh);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
  };
}

type Row = { id: string; status: ActionStatus; dueOn: string; title: string; details: string };

export function ActionRows({ actions, status, demo }: { actions: Row[]; status?: string; demo: boolean }) {
  const today = useSyncExternalStore(watchDate, todayIso, () => "");
  if (!today && (status === "today" || status === "overdue")) {
    return <p role="status">Checking local date…</p>;
  }
  const rows = actions.filter(action => {
    if (status === "today") return action.dueOn === today;
    if (status === "overdue") return isOverdue(action.dueOn, action.status, today);
    return true;
  });
  return (
    <ul className="mt-4 grid gap-3">
      {rows.map((action) => (
        <li key={action.id} className="grid gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-[1fr_180px]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={action.status} />
              {today && isOverdue(action.dueOn, action.status, today) ? <span className="text-xs font-medium text-destructive">Overdue</span> : null}
            </div>
            <p className="mt-2 font-medium">{action.title}</p>
            <p className="text-sm text-muted-foreground">
              {action.details}
            </p>
          </div>
          <ActionStatusSelect id={action.id} status={action.status} demo={demo} />
        </li>
      ))}
      {!rows.length ? <li className="text-sm text-muted-foreground">No actions in this view.</li> : null}
    </ul>
  );
}
