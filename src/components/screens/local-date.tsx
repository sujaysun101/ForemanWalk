"use client";

import { useSyncExternalStore } from "react";
import { isOverdue, todayIso } from "@/lib/dates";

function watchDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 30_000);
  window.addEventListener("focus", refresh);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
  };
}

const listeners = new Set<() => void>();
let stopWatching: (() => void) | undefined;

function subscribe(refresh: () => void) {
  listeners.add(refresh);
  stopWatching ??= watchDate(() => listeners.forEach((notify) => notify()));
  return () => {
    listeners.delete(refresh);
    if (!listeners.size) {
      stopWatching?.();
      stopWatching = undefined;
    }
  };
}

export function useLocalDate() {
  return useSyncExternalStore(subscribe, todayIso, () => "");
}

export function OverdueCount({ openDueDates }: { openDueDates: string[] }) {
  const today = useLocalDate();
  return today ? openDueDates.filter((dueOn) => dueOn < today).length : "…";
}

export function OverdueLabel({ dueOn, status }: { dueOn: string; status: string }) {
  const today = useLocalDate();
  return today && isOverdue(dueOn, status, today) ? " · overdue" : null;
}
