"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, FileText, ImageUp, Trash2 } from "lucide-react";
import { Header } from "@/components/Header";
import { useUi } from "@/components/Providers";
import { Button, cx, ErrorPanel, ICON, Money, Skeleton } from "@/components/ui";
import { isAppError, toAppError } from "@/core/errors";
import { addUpload, loadSampleManifest, openSample, precomputedSamples, type SampleInfo } from "@/lib/bills";
import { formatMonth } from "@/lib/format";
import { billStore, imageSrc, type BillRecord } from "@/lib/store";

const PROVIDER_NAME: Record<string, string> = { KE: "K-Electric", LESCO: "LESCO", IESCO: "IESCO" };

function providerFromName(file: string): string {
  const f = file.toUpperCase();
  if (f.startsWith("KESC") || f.startsWith("KE_")) return "KE";
  if (f.startsWith("LESCO")) return "LESCO";
  if (f.startsWith("IESCO")) return "IESCO";
  return "";
}

export default function Home() {
  const router = useRouter();
  const { openHow } = useUi();
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [samples, setSamples] = useState<SampleInfo[] | null>(null);
  const [precomputed, setPrecomputed] = useState<Set<string>>(new Set());
  const [recent, setRecent] = useState<BillRecord[] | null>(null);

  useEffect(() => {
    loadSampleManifest().then(setSamples);
    precomputedSamples().then((p) => setPrecomputed(new Set(p.map((f) => f.fileName.replace(/\.[^.]+$/, "")))));
    billStore.list().then((r) => setRecent(r.filter((b) => !b.sample || b.facts)));
  }, []);

  const handleFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      setError(null);
      setBusy(true);
      try {
        const id = await addUpload(file);
        router.push(`/bill?id=${id}`);
      } catch (e) {
        setError(isAppError(e) ? e.message : toAppError(e).message);
        setBusy(false);
      }
    },
    [router],
  );

  // Paste from clipboard (Ctrl/Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file");
      const f = item?.getAsFile();
      if (f) {
        e.preventDefault();
        handleFile(new File([f], f.name || "pasted-bill.png", { type: f.type }));
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFile]);

  const removeRecent = async (id: string) => {
    await billStore.delete(id);
    setRecent((r) => r?.filter((b) => b.id !== id) ?? null);
  };

  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-[760px] px-4 sm:px-6 pt-8 sm:pt-14 pb-16">
        <h1 className="display text-[28px] sm:text-[40px] font-semibold max-w-[16ch] sm:max-w-none">Understand your electricity bill in seconds.</h1>
        <p className="mt-2 text-ink-2 text-[17px]">K-Electric, LESCO and IESCO. Photo, scan or screenshot.</p>

        {/* Drop zone: the one primary action */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cx(
            "mt-7 relative rounded-[16px] border-2 border-dashed transition-colors duration-200",
            "min-h-[240px] flex flex-col items-start justify-end p-5 sm:p-7",
            drag ? "border-volt bg-surface-2" : "border-line bg-surface",
          )}
        >
          <BillOutline className={cx("absolute right-5 top-5 sm:right-7 sm:top-7 transition-colors", drag ? "text-volt-ink" : "text-ink-3")} />
          <p className="text-[22px] font-semibold display max-w-[18ch]">{busy ? "Preparing your bill…" : "Drop a bill here or choose a photo"}</p>
          <p className="text-ink-2 text-[14px] mt-1">PNG, JPG or WebP, up to 15 MB. You can also paste a screenshot.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button size="lg" onClick={() => fileRef.current?.click()} loading={busy} loadingText="Preparing" icon={<ImageUp {...ICON} aria-hidden />}>
              Choose a photo
            </Button>
            <Button size="lg" variant="secondary" className="sm:hidden" onClick={() => camRef.current?.click()} disabled={busy} icon={<Camera {...ICON} aria-hidden />}>
              Take a photo
            </Button>
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" className="sr-only" tabIndex={-1} onChange={(e) => handleFile(e.target.files?.[0])} aria-label="Choose a bill image" />
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={(e) => handleFile(e.target.files?.[0])} aria-label="Take a photo of a bill" />
        </div>
        {error && <ErrorPanel className="mt-3" message={error} actionLabel="Choose another file" onAction={() => fileRef.current?.click()} />}

        {/* Samples */}
        {(samples === null || samples.length > 0) && (
          <section className="mt-10" aria-labelledby="samples-h">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="samples-h" className="text-[17px] font-semibold">
                Try a sample
              </h2>
              <span className="text-[13px] text-ink-3">{precomputed.size ? "Opens instantly, no key needed" : "Real bills from the challenge set"}</span>
            </div>
            <ul className="mt-3 -mx-4 px-4 sm:mx-0 sm:px-0 flex gap-3 overflow-x-auto no-scrollbar snap-x pb-1">
              {samples === null
                ? Array.from({ length: 5 }).map((_, i) => (
                    <li key={i}>
                      <Skeleton className="w-[120px] h-[176px]" />
                    </li>
                  ))
                : samples.map((s) => {
                    const p = providerFromName(s.file);
                    return (
                      <li key={s.id} className="snap-start shrink-0">
                        <button
                          onClick={async () => {
                            setBusy(true);
                            try {
                              router.push(`/bill?id=${await openSample(s)}`);
                            } catch (e) {
                              setError(toAppError(e).message);
                              setBusy(false);
                            }
                          }}
                          className="group block w-[120px] text-left"
                          aria-label={`Open sample ${PROVIDER_NAME[p] ?? ""} bill ${s.id}`}
                        >
                          <span className="block h-[148px] rounded-[12px] overflow-hidden border border-line bg-surface-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={s.thumb} alt="" loading="lazy" width={120} height={148} className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.03]" />
                          </span>
                          <span className="mt-1.5 flex items-center justify-between text-[13px]">
                            <span className="font-semibold">{p || "Bill"}</span>
                            <span className="num text-ink-3 text-[12px]">{s.id.replace(/^[A-Z]+_/, "")}</span>
                          </span>
                          {precomputed.has(s.id) && <span className="block text-[12px] text-ink-3">Sample, precomputed</span>}
                        </button>
                      </li>
                    );
                  })}
            </ul>
          </section>
        )}

        {/* Recent */}
        <section className="mt-10" aria-labelledby="recent-h">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="recent-h" className="text-[17px] font-semibold">
              Recent bills
            </h2>
            <span className="text-[13px] text-ink-3">Stored only in this browser</span>
          </div>
          {recent === null ? (
            <Skeleton className="mt-3 h-16 w-full" />
          ) : recent.length === 0 ? (
            <p className="mt-3 text-ink-2 text-[14px]">Bills you open will appear here.</p>
          ) : (
            <ul className="mt-3 rounded-[16px] border border-line bg-surface divide-y divide-[var(--line)] overflow-hidden">
              {recent.map((b) => {
                const l = b.facts?.level1;
                return (
                  <li key={b.id} className="flex items-center">
                    <Link href={`/bill?id=${b.id}`} className="flex-1 min-w-0 flex items-center gap-3 p-3 pr-1 hover:bg-surface-2">
                      <span className="w-10 h-12 rounded-[8px] overflow-hidden border border-line bg-surface-2 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imageSrc(b)} alt="" className="w-full h-full object-cover object-top" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium truncate">
                          {l ? `${l.provider ? PROVIDER_NAME[l.provider] : "Bill"} · ${formatMonth(l.bill_month)}` : "Not read yet"}
                        </span>
                        <span className="block text-[13px] text-ink-3 truncate">{b.sample ? "Sample" : b.fileName}</span>
                      </span>
                      {l?.payable_within_due_date != null && <Money value={l.payable_within_due_date} className="text-[14px] shrink-0" showCredit={false} />}
                      <ChevronRight size={18} strokeWidth={1.5} className="text-ink-3 shrink-0" aria-hidden />
                    </Link>
                    <button onClick={() => removeRecent(b.id)} aria-label="Delete from this device" className="w-11 h-11 mr-1 grid place-items-center rounded-full text-ink-3 hover:text-alert hover:bg-surface-2 shrink-0">
                      <Trash2 size={18} strokeWidth={1.5} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <footer className="mt-12 pt-5 border-t border-line text-[13px] text-ink-3 flex flex-wrap gap-x-4 gap-y-1">
          <span>Your bill is sent only to the AI model to read it. Nothing is stored on a server.</span>
          <button onClick={openHow} className="underline underline-offset-2 hover:text-ink">
            How it works
          </button>
          <Link href="/batch" className="underline underline-offset-2 hover:text-ink inline-flex items-center gap-1">
            <FileText size={14} strokeWidth={1.5} aria-hidden /> Batch CSV
          </Link>
        </footer>
      </main>
    </>
  );
}

function BillOutline({ className }: { className?: string }) {
  return (
    <svg width="56" height="72" viewBox="0 0 56 72" fill="none" aria-hidden className={className}>
      <path d="M4 3h48v63l-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4V3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M12 14h20M12 22h32M12 30h32M12 38h24" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="11" y="47" width="34" height="8" rx="2" fill="var(--volt)" stroke="none" opacity=".9" />
    </svg>
  );
}
