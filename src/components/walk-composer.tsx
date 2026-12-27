"use client";

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { WalkSession } from "./walk-session";
import { clearWalk, recoverWalk, storeWalk, type Recovered, type WalkFields } from "@/lib/walk-draft";
import { saveWalk } from "@/lib/actions";
import { CATEGORY_META, SEVERITY_META } from "@/lib/brand";
import { shiftDate, todayIso } from "@/lib/dates";
import { photoError, photoSize, type photoLimits } from "@/lib/photo-limits";
import type { Category, Severity } from "@/lib/types";
import { cn } from "@/lib/utils";

type SiteOption = { id: string; name: string };
type CrewOption = { id: string; name: string; role: string; siteId: string | null; trade: string };

type Draft = WalkFields["drafts"][number];

const STEPS = ["Details", "Photos", "Findings"];

type Props = {
  limits: typeof photoLimits;
  sites: SiteOption[];
  crew: CrewOption[];
  conductedBy: string;
  demo: boolean;
  basePath: string;
  scope?: string;
};

export function WalkComposer(props: Props) {
  const session = useContext(WalkSession);
  const scope = props.scope ?? "demo:" + session;
  const [version, reset] = useState(0);
  useEffect(() => {
    const restart = () => reset(v => v + 1);
    window.addEventListener("walk-reset", restart);
    return () => window.removeEventListener("walk-reset", restart);
  }, []);
  if (!session || (!props.demo && session !== scope)) return null;
  return <Recovery key={scope + version} {...props} scope={scope} />;
}

function Recovery(props: Props & { scope: string }) {
  const [initial, setInitial] = useState<Recovered | null>();
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => () => previews.forEach(url => URL.revokeObjectURL(url)), [previews]);
  const [resume, setResume] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    recoverWalk(props.scope).then(saved => {
      if (!active) return;
      if (saved && !props.sites.some(site => site.id === saved.siteId)) {
        clearWalk();
        setInitial(null);
      } else {
        setPreviews(saved?.files.map(file => URL.createObjectURL(file)) ?? []);
        setInitial(saved);
      }
    }).catch(() => {
      if (!active) return;
      clearWalk();
      setUnavailable(true);
      setInitial(null);
    });
    return () => { active = false; };
  }, [props.scope, props.sites]);

  function discard() {
    clearWalk();
    setInitial(null);
    setPreviews([]);
    setResume(false);
  }

  const awaitingResume = Boolean(initial && !resume && !initial.pending);
  useEffect(() => {
    if (!awaitingResume) return;
    function dismiss() {
      setInitial(null);
      setPreviews([]);
    }
    window.addEventListener("walk-backup-expired", dismiss);
    return () => window.removeEventListener("walk-backup-expired", dismiss);
  }, [awaitingResume]);

  if (initial === undefined) return null;
  if (initial && awaitingResume) {
    return (
      <section className="mx-auto grid max-w-md gap-4">
        <p>There’s an unfinished walk in this tab.</p>
        <button type="button" className="h-10 rounded-lg bg-primary font-medium text-primary-foreground" onClick={() => initial.expires <= Date.now() ? discard() : setResume(true)}>Resume walk</button>
        <button type="button" className="h-10 rounded-lg border" onClick={discard}>Discard draft</button>
      </section>
    );
  }
  return (
    <>
      {unavailable && <p role="alert">This tab couldn’t restore the draft. Keep it open until you finish saving.</p>}
      <Editor {...props} initial={initial} previews={previews} setPreviews={setPreviews} />
    </>
  );
}

type EditorProps = Props & {
  scope: string;
  initial: Recovered | null;
  previews: string[];
  setPreviews: (urls: string[]) => void;
};

function Editor({ limits, sites, crew, conductedBy, demo, basePath, scope, initial, previews, setPreviews }: EditorProps) {
  const submissionId = useRef<string | null>(initial?.pending ? JSON.parse(initial.pending).submissionId : null);
  const [retry, setRetry] = useState(initial?.pending ?? null);
  const [step, setStep] = useState(initial?.step ?? 0);
  const [siteId, setSiteId] = useState(initial?.siteId ?? sites[0]?.id ?? "");
  const [walkedOn, setWalkedOn] = useState(initial?.walkedOn ?? todayIso());
  const [walker, setWalker] = useState(initial?.walker ?? conductedBy);
  const [weather, setWeather] = useState(initial?.weather ?? "Overcast, 54°F");
  const [crewCount, setCrewCount] = useState(initial?.crewCount ?? 12);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [files, setFiles] = useState<File[]>(initial?.files ?? []);
  const [drafts, setDrafts] = useState<Draft[]>(initial?.drafts ?? []);
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [sample, setSample] = useState(initial?.sample ?? false);
  const [error, setError] = useState("");
  const [analysisError, setAnalysisError] = useState(initial?.analysisError ?? "");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  const sizeError = photoError(files, limits);
  const [warning, setWarning] = useState("");
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    const expire = () => setWarning("Draft backup expired.");
    window.addEventListener("walk-backup-expired", expire);
    return () => {
      mounted.current = false;
      window.removeEventListener("walk-backup-expired", expire);
    };
  }, []);
  const lastFiles = useRef(files);
  const writing = useRef<Promise<void> | null>(null);
  const fields = useMemo(() => ({
    step, siteId, walkedOn, walker, weather, crewCount, notes, drafts, summary, sample, analysisError, pending: retry,
  }), [step, siteId, walkedOn, walker, weather, crewCount, notes, drafts, summary, sample, analysisError, retry]);
  const pristine = useRef(fields);

  useLayoutEffect(() => {
    if (warning || (fields === pristine.current && !initial && !files.length)) return;
    const changed = lastFiles.current !== files;
    lastFiles.current = files;
    const write = storeWalk(scope, fields, sizeError ? [] : files, changed).catch(() => {
      if (!mounted.current || lastFiles.current !== files) return;
      clearWalk();
      setWarning("Draft backup unavailable.");
    });
    if (changed) writing.current = write;
  }, [fields, files, scope, initial, warning, sizeError]);

  function discard() {
    clearWalk();
    window.dispatchEvent(new Event("walk-reset"));
  }

  const notice = warning
    ? <p role="alert">{warning} Keep this tab open until the walk saves.</p>
    : <p className="text-sm text-muted-foreground">Drafts stay in this tab for up to 30 minutes. Discard before sharing this device.</p>;
  const discardButton = <button type="button" disabled={saving || reading} className="h-10 rounded-lg border px-4 text-sm" onClick={discard}>Discard draft</button>;

  const leads = useMemo(() => {
    const onSite = crew.filter((member) => member.role === "crew_lead" && (member.siteId === siteId || !member.siteId));
    return onSite.length ? onSite : crew.filter((member) => member.role === "crew_lead");
  }, [crew, siteId]);

  const totalBytes = files.reduce((total, file) => total + file.size, 0);
  const tooLargeToRead = totalBytes > limits.analyze;
  const unreviewed = tooLargeToRead || Boolean(analysisError);

  function updateFiles(next: File[]) {
    if (next.length > 6) {
      setError("Choose up to 6 photos. No new photos were added.");
      return;
    }
    setFiles(next);
    setPreviews(next.map((file) => URL.createObjectURL(file)));
    setAnalysisError("");
    setError("");
    setDrafts([]);
    setSample(false);
    setSummary("");
  }

  async function readPhotos() {
    if (sizeError || tooLargeToRead) return;
    if (!files.length) {
      setError("Add at least one photo.");
      return;
    }
    setAnalysisError("");
    setReading(true);
    setError("");
    try {
      const images = await Promise.all(files.map(fileToImage));
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images }),
      });
      const data = (await response.json()) as {
        error?: string;
        sample?: boolean;
        summary?: string;
        findings?: Array<Omit<Draft, "key" | "include" | "assigneeId" | "dueOn" | "actionTitle"> & { suggestedAction: string }>;
      };
      if (!response.ok || !Array.isArray(data.findings)) {
        setAnalysisError(data.error || "The photos could not be read.");
        return;
      }
      const assignee = leads[0]?.id ?? crew[0]?.id ?? "";
      setSample(Boolean(data.sample));
      setSummary(data.summary || "Walk recorded.");
      setDrafts(
        data.findings.map((finding, index) => ({
          key: `${index}-${finding.title}`,
          photoIndex: finding.photoIndex,
          category: finding.category,
          severity: finding.severity,
          title: finding.title,
          description: finding.description,
          boundingDescription: finding.boundingDescription,
          oshaCategory: finding.oshaCategory,
          sample: Boolean(data.sample),
          include: true,
          assigneeId: assignee,
          dueOn: shiftDate(finding.severity === "critical" || finding.severity === "high" ? 2 : 5),
          actionTitle: finding.suggestedAction,
        })),
      );
      setStep(2);
    } catch {
      setAnalysisError("The photos could not be read.");
    } finally {
      setReading(false);
    }
  }

  async function save() {
    if (sizeError) {
      setStep(1);
      return;
    }
    if (!siteId) {
      setError("Choose a site.");
      return;
    }
    const kept = unreviewed ? [] : drafts.filter((draft) => draft.include);
    if (kept.length && !crew.length) {
      setError("Add a crew lead before assigning actions.");
      return;
    }
    if (kept.some((draft) => !draft.assigneeId || !draft.actionTitle.trim())) {
      setError("Each finding needs an action and a crew lead.");
      return;
    }
    submissionId.current ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    await submit(
      JSON.stringify({
        submissionId: submissionId.current,
        siteId,
        walkedOn,
        conductedBy: walker,
        weather,
        crewCount,
        notes,
        summary: unreviewed ? "Unreviewed walk" : summary,
        unreviewed,
        sample: !unreviewed && sample,
        findings: kept.map((draft) => ({
          photoIndex: draft.photoIndex,
          category: draft.category,
          severity: draft.severity,
          title: draft.title,
          description: draft.description,
          boundingDescription: draft.boundingDescription,
          oshaCategory: draft.oshaCategory,
          sample: draft.sample,
          action: { title: draft.actionTitle, assigneeId: draft.assigneeId, dueOn: draft.dueOn },
        })),
      }),
    );
  }

  async function checkpoint(pending: string | null) {
    if (warning || !mounted.current) return;
    try {
      await storeWalk(scope, { ...fields, pending }, files, false);
    } catch {
      clearWalk();
      setWarning("Draft backup unavailable.");
    }
  }

  async function submit(payload: string) {
    const formData = new FormData();
    formData.set("demo", demo ? "1" : "0");
    formData.set("basePath", basePath);
    formData.set("scope", scope);
    formData.set("payload", payload);
    files.forEach((file) => formData.append("files", file));
    setSaving(true);
    setError("");
    try {
      await writing.current;
      if (!mounted.current) return;
      await checkpoint(payload);
      const result = await saveWalk(formData);
      if (result) {
        await checkpoint(null);
        setRetry(null);
        setError(result.error);
      } else {
        clearWalk(payload);
      }
    } catch (error) {
      if (isRedirect(error)) {
        clearWalk(payload);
        throw error;
      }
      setRetry(payload);
    } finally {
      setSaving(false);
    }
  }

  if (retry) {
    return (
      <section className="mx-auto grid max-w-md gap-4">
        {notice}
        <p role="alert">We couldn’t confirm the save. Retry to open the saved walk or finish saving it.</p>
        <button type="button" disabled={saving} className="h-10 rounded-lg bg-primary font-medium text-primary-foreground disabled:opacity-60" onClick={() => submit(retry)}>
          {saving ? "Saving the walk…" : "Retry save"}
        </button>
        {discardButton}
      </section>
    );
  }

  return (
    <div inert={saving} className="mx-auto grid max-w-4xl gap-6">
      <ol className="flex gap-2" aria-label="Walk steps">
        {STEPS.map((label, index) => (
          <li key={label} className={cn("rounded-full px-3 py-1 text-sm", index === step ? "bg-ink text-hivis" : "bg-muted text-muted-foreground")}>
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <section className="grid gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
          <label className="grid gap-1.5 text-sm font-medium">
            Site
            <select className="field" value={siteId} onChange={(event) => setSiteId(event.target.value)}>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">
              Date
              <input className="field" type="date" value={walkedOn} onChange={(event) => setWalkedOn(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Crew on site
              <input className="field" type="number" min={1} max={400} value={crewCount} onChange={(event) => setCrewCount(Number(event.target.value))} />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">
              Walked by
              <input className="field" value={walker} onChange={(event) => setWalker(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Weather
              <input className="field" value={weather} onChange={(event) => setWeather(event.target.value)} />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm font-medium">
            Notes
            <textarea className="field min-h-24" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What was happening on the floor?" />
          </label>
          <button type="button" className="h-10 rounded-lg bg-primary text-sm font-medium text-primary-foreground" onClick={() => setStep(1)}>
            Add photos
          </button>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="grid gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
          <label className="grid cursor-pointer gap-2 rounded-xl border border-dashed p-8 text-center">
            <span className="font-medium">Drop site photos or click to choose</span>
            <span className="text-sm text-muted-foreground">Up to 6 JPEG, PNG, or WebP photos. {photoSize(limits.perPhoto)} each, {photoSize(limits.save)} total. Keep people out of frame when possible.</span>
            <input
              className="sr-only"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={reading || saving}
              multiple
              onChange={(event) => {
                const input = event.currentTarget;
                if (input.files?.length) updateFiles([...files, ...Array.from(input.files)]);
                input.value = "";
              }}
            />
          </label>
          {files.length > 0 ? (
            <div className="text-sm">
              <p className="font-medium">{files.length} of 6 photos · {photoSize(totalBytes)} of {photoSize(limits.save)}</p>
              {sizeError ? <p role="alert" className="mt-1 text-destructive">{sizeError} Photos won’t be backed up until this is fixed.</p> : null}
            </div>
          ) : null}
          {previews.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {previews.map((src, index) => (
                <li key={src} className="overflow-hidden rounded-xl ring-1 ring-foreground/10">
                  {files[index].size ? (
                    // eslint-disable-next-line @next/next/no-img-element -- blob previews are not valid next/image sources
                    <img src={src} alt={`Selected site photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" />
                  ) : (
                    <p className="grid aspect-[4/3] place-items-center bg-muted text-sm">Empty file</p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-1 px-2 text-xs">
                    <span>{photoSize(files[index].size)}</span>
                    <button
                      type="button"
                      className="min-h-10 font-medium underline underline-offset-2"
                      disabled={reading || saving}
                      aria-label={`Remove photo ${index + 1}: ${files[index].name}`}
                      onClick={() => updateFiles(files.filter((_, i) => i !== index))}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={reading || saving} className="h-10 rounded-lg border px-4 text-sm" onClick={() => setStep(0)}>
              Back
            </button>
            {!sizeError && !tooLargeToRead ? (
              <button type="button" disabled={reading || saving} className="h-10 rounded-lg bg-hivis px-4 text-sm font-medium text-ink disabled:opacity-60" onClick={readPhotos}>
                {reading ? "Reading the site…" : analysisError ? "Retry analysis" : "Read photos"}
              </button>
            ) : null}
          </div>
          {!sizeError && unreviewed ? (
            <div className="grid gap-3 rounded-xl bg-muted p-4 text-sm">
              <p role="alert" className="font-medium">
                {tooLargeToRead ? `Analysis needs ${photoSize(limits.analyze)} or less. Remove photos or save unreviewed.` : analysisError}
              </p>
              <p>Selected photos and notes will be saved without findings. Check for hazards manually.</p>
              <button type="button" disabled={saving} className="h-10 rounded-lg bg-primary font-medium text-primary-foreground disabled:opacity-60" onClick={save}>
                {saving ? "Saving the walk…" : "Save unreviewed walk"}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {step === 2 ? (
        <section className="grid gap-4">
          {sample ? (
            <p className="rounded-xl bg-hivis/50 px-4 py-3 text-sm text-ink">
              Sample reading. Set ANTHROPIC_API_KEY to have Claude look at these photos. You can still file this walk.
            </p>
          ) : (
            <p className="rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10">{summary}</p>
          )}
          {!drafts.length ? <p className="text-sm text-muted-foreground">No findings were returned. You can still save the walk.</p> : null}
          {drafts.map((draft, index) => (
            <article key={draft.key} className={cn("grid gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10", !draft.include && "opacity-50")}>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.include}
                    onChange={(event) => updateDraft(setDrafts, index, { include: event.target.checked })}
                  />
                  Keep
                </label>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", SEVERITY_META[draft.severity].className)}>{SEVERITY_META[draft.severity].label}</span>
                <span className="text-xs text-muted-foreground">{CATEGORY_META[draft.category].label} · Photo {draft.photoIndex + 1}</span>
              </div>
              <label className="grid gap-1 text-sm font-medium">
                Finding
                <input className="field" value={draft.title} onChange={(event) => updateDraft(setDrafts, index, { title: event.target.value })} />
              </label>
              <p className="text-sm text-muted-foreground">{draft.description}</p>
              <p className="text-sm"><span className="font-medium">In the frame: </span>{draft.boundingDescription}</p>
              <p className="text-xs text-muted-foreground">{draft.oshaCategory}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Severity
                  <select className="field" value={draft.severity} onChange={(event) => updateDraft(setDrafts, index, { severity: event.target.value as Severity })}>
                    {Object.entries(SEVERITY_META).map(([key, meta]) => (
                      <option key={key} value={key}>{meta.label}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Category
                  <select className="field" value={draft.category} onChange={(event) => updateDraft(setDrafts, index, { category: event.target.value as Category })}>
                    {Object.entries(CATEGORY_META).map(([key, meta]) => (
                      <option key={key} value={key}>{meta.label}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium sm:col-span-2">
                  Corrective action
                  <input className="field" value={draft.actionTitle} onChange={(event) => updateDraft(setDrafts, index, { actionTitle: event.target.value })} />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Crew lead
                  <select className="field" value={draft.assigneeId} onChange={(event) => updateDraft(setDrafts, index, { assigneeId: event.target.value })}>
                    {crew.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} · {member.trade}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Due
                  <input className="field" type="date" value={draft.dueOn} onChange={(event) => updateDraft(setDrafts, index, { dueOn: event.target.value })} />
                </label>
              </div>
            </article>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="h-10 rounded-lg border px-4 text-sm" onClick={() => setStep(1)}>
              Back
            </button>
            <button type="button" disabled={saving} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60" onClick={save}>
              {saving ? "Saving the walk…" : "Save walk and daily log"}
            </button>
          </div>
        </section>
      ) : null}

      {notice}
      {discardButton}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}

function updateDraft(setDrafts: React.Dispatch<React.SetStateAction<Draft[]>>, index: number, patch: Partial<Draft>) {
  setDrafts((current) => current.map((draft, itemIndex) => (itemIndex === index ? { ...draft, ...patch } : draft)));
}

function fileToImage(file: File): Promise<{ mediaType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const data = result.includes(",") ? result.split(",")[1] : result;
      resolve({ mediaType: file.type || "image/jpeg", data });
    };
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });
}

function isRedirect(error: unknown): boolean {
  return typeof error === "object" && error !== null && "digest" in error && String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT");
}
