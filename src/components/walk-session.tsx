"use client";

import { useAuth } from "@clerk/nextjs";
import { createContext, useEffect } from "react";
import { expireWalk, sweepPhotos } from "@/lib/walk-draft";

export const WalkSession = createContext<string | null>("preview");

export function WalkSessionProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, userId, orgId, sessionId } = useAuth();
  const scope = !isLoaded ? null : userId ? JSON.stringify([userId, orgId ?? null, sessionId]) : "signed-out";
  useEffect(() => {
    if (scope) expireWalk(scope, true);
  }, [scope]);
  return <WalkSession.Provider value={scope}>{children}</WalkSession.Provider>;
}

export function WalkCleanup() {
  useEffect(() => {
    function cleanup() {
      expireWalk();
      void sweepPhotos().catch(() => {});
    }
    cleanup();
    const timer = setInterval(cleanup, 60_000);
    window.addEventListener("pageshow", cleanup);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pageshow", cleanup);
    };
  }, []);
  return null;
}
