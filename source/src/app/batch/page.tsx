"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, Download, FileArchive, FolderOpen, Loader2, Package, Play, Square } from "lucide-react";
import { Header } from "@/components/Header";
import { Button, Card, cx, ErrorPanel, ICON } from "@/components/ui";
import { runBatch, type BatchCache, type BatchResult, type BillStatus } from "@/core/batch";
import { parseCsv, type CsvTable, level2Columns } from "@/core/csv";
import { toAppError } from "@/core/errors";
import { useConnection } from "@/lib/connection";
import { prepareImage } from "@/lib/image";
import { billStore } from "@/lib/store";

interface Item {
  fileName: string;
  billId: string;
  file?: File;
  url?: string;
  preview: string;
}

const isImage = (n: string) => /\.(png|jpe?g|webp)$/i.test(n);
const stem = (n: string) => n.replace(/\.[^.]+$/, "");

function statusText(s: BillStatus | undefined): string {
  if (!s) return "Ready";
  switch (s.state) {
    case "queued": return "Queued";
    case "reading": return "Reading";
    case "checking": return "Checking";
    case "answering": return `Answering ${s.done}/${s.total}`;
    case "done": return s.checks === "not a bill" ? "Not a bill" : `Done · ${s.checks} checks`;
    case "error": return "Error";
    case "missing": return "No image";
  }
}

function download(name: string, data: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** IndexedDB-free in-memory cache for the browser run (results are saved as bills when done). */
const memCache = (): BatchCache => {
  const f = new Map();
  const a = new Map();
  return { getFacts: async (k) => f.get(k), setFacts: async (k, v) => void f.set(k, v), getAnswer: async (k) => a.get(k), setAnswer: async (k, v) => void a.set(k, v) };
};

export default function BatchPage() {
  const router = useRouter();
  const { conn, getClient, openConnect, remaining } = useConnection();
  const [items, setItems] = useState<Item[]>([]);
  const [l1, setL1] = useState<CsvTable | null>(null);
  const [l2, setL2] = useState<CsvTable | null>(null);
  const [status, setStatus] = useState<Record<string, BillStatus>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [t0, setT0] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [bundled, setBundled] = useState<boolean | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/test-set/manifest.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((m: { bills: string[]; templates: string[] } | null) => setBundled(Boolean(m && m.bills.length && m.templates.length === 2)))
      .catch(() => setBundled(false));
  }, []);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  const addFiles = async (files: File[]) => {
    setError(null);
    setResult(null);
    const imgs = files.filter((f) => isImage(f.name));
    const csvs = files.filter((f) => /\.csv$/i.test(f.name));
    for (const c of csvs) {
      try {
        const t = parseCsv(await c.text());
        if (/level1/i.test(c.name)) setL1(t);
        else if (/level2/i.test(c.name)) setL2(t);
      } catch (e) {
        setError(toAppError(e).message);
      }
    }
    if (imgs.length) {
      items.forEach((i) => i.file && URL.revokeObjectURL(i.preview));
      setItems(imgs.sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ fileName: f.name, billId: stem(f.name), file: f, preview: URL.createObjectURL(f) })));
      setStatus({});
    }
  };

  const useBundled = async () => {
    setError(null);
    setResult(null);
    try {
      const m = (await (await fetch("/test-set/manifest.json")).json()) as { bills: string[] };
      const [t1, t2] = await Promise.all(["level1.csv", "level2.csv"].map(async (n) => parseCsv(await (await fetch(`/test-set/${n}`)).text())));
      setL1(t1);
      setL2(t2);
      setItems(m.bills.map((b) => ({ fileName: b, billId: stem(b), url: `/test-set/bills/${b}`, preview: `/test-set/bills/${b}` })));
      setStatus({});
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  const questionCount = l2?.rows.length ?? 0;
  const demoShort = conn.mode === "demo" && (items.length > remaining.bills || questionCount > remaining.questions);
  const ready = items.length > 0 && l1 && l2;

  const start = async () => {
    if (!l1 || !l2) return;
    let client;
    try {
      client = getClient();
    } catch (e) {
      return setError(toAppError(e).message);
    }
    if (!client) return openConnect("Connect a key to run a batch.");
    if (demoShort) return;
    if (conn.mode === "demo") {
      for (let i = 0; i < items.length; i++) getClient("bill");
      for (let i = 0; i < questionCount; i++) getClient("question");
    }
    setRunning(true);
    setError(null);
    setResult(null);
    setT0(Date.now());
    ctrl.current = new AbortController();
    const prepared = new Map<string, string>();
    try {
      const res = await runBatch({
        images: items.map((it) => ({
          fileName: it.fileName,
          load: async () => {
            const blob = it.file ?? new File([await (await fetch(it.url!)).blob()], it.fileName, { type: "image/png" });
            const p = await prepareImage(blob, it.fileName);
            prepared.set(it.fileName, p.dataUrl);
            return { dataUrl: p.dataUrl, hash: p.hash };
          },
        })),
        level1Template: l1,
        level2Template: l2,
        client,
        concurrency: 2,
        votes: 1,
        cache: memCache(),
        signal: ctrl.current.signal,
        onProgress: (p) => setStatus((s) => ({ ...s, [p.billId]: p.status })),
      });
      // Save each read bill so it can be opened in the normal bill view.
      for (const [billId, facts] of res.facts) {
        if (!facts) continue;
        const it = items.find((i) => i.billId === billId);
        await billStore.put({ id: facts.id, fileName: it?.fileName ?? facts.fileName, imageDataUrl: prepared.get(it?.fileName ?? "") , facts, createdAt: new Date().toISOString() });
      }
      setResult(res);
      if ("error" in res.report.validation) setError(res.report.validation.error);
    } catch (e) {
      const err = toAppError(e);
      setError(err.code === "aborted" ? "Run cancelled." : err.message);
    } finally {
      setRunning(false);
    }
  };

  const doneCount = Object.values(status).filter((s) => s.state === "done" || s.state === "error" || s.state === "missing").length;
  const answered = Object.values(status).reduce((n, s) => n + (s.state === "answering" ? s.done : s.state === "done" ? s.answers : 0), 0);
  const total = items.length + questionCount;
  const progress = total ? Math.min(1, (doneCount + answered) / total) : 0;
  const elapsed = t0 ? Math.floor(((running ? now : (result ? Date.parse(result.report.finishedAt) : now)) - t0) / 1000) : 0;
  const valid = result && !("error" in result.report.validation);

  const zip = async () => {
    if (!result) return;
    const JSZip = (await import("jszip")).default;
    const z = new JSZip();
    z.file("level1.csv", result.level1Csv);
    z.file("level2.csv", result.level2Csv);
    z.file("run-report.json", JSON.stringify(result.report, null, 2));
    download("billuminate-output.zip", await z.generateAsync({ type: "blob" }));
  };

  const byBill = useMemo(() => new Map(result?.report.bills.map((b) => [b.billId, b]) ?? []), [result]);

  return (
    <>
      <Header back />
      <main id="main" className="mx-auto max-w-[1040px] px-4 sm:px-6 py-6 sm:py-10">
        <h1 className="display text-[28px] font-semibold">Bills to CSV</h1>
        <p className="text-ink-2 mt-1 max-w-[60ch]">Read a folder of bills and answer every question in the templates. Produces level1.csv and level2.csv with the same code as the command line.</p>

        <Card className="mt-6 p-5 sm:p-6">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addFiles([...e.dataTransfer.files]);
            }}
            className="rounded-[12px] border-2 border-dashed border-line p-5 flex flex-wrap items-center gap-3"
          >
            <FolderOpen {...ICON} className="text-ink-3" aria-hidden />
            <p className="flex-1 min-w-[200px] text-ink-2">Drop bill images and the two templates here, or choose a folder.</p>
            <Button variant="secondary" onClick={() => folderRef.current?.click()} disabled={running}>Choose folder</Button>
            <Button variant="secondary" onClick={() => filesRef.current?.click()} disabled={running}>Choose files</Button>
            {bundled && <Button variant="secondary" onClick={useBundled} disabled={running} icon={<Package {...ICON} aria-hidden />}>Use bundled test set</Button>}
            <input ref={folderRef} type="file" className="sr-only" tabIndex={-1} multiple {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} onChange={(e) => addFiles([...(e.target.files ?? [])])} aria-label="Choose a folder of bills" />
            <input ref={filesRef} type="file" className="sr-only" tabIndex={-1} multiple accept=".png,.jpg,.jpeg,.webp,.csv" onChange={(e) => addFiles([...(e.target.files ?? [])])} aria-label="Choose bill images and templates" />
          </div>

          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
            <li className={items.length ? "text-ink" : "text-ink-3"}>{items.length ? <Check size={16} className="inline text-credit mr-1" aria-hidden /> : null}{items.length} bill images</li>
            <li className={l1 ? "text-ink" : "text-ink-3"}>{l1 ? <Check size={16} className="inline text-credit mr-1" aria-hidden /> : null}level1.csv {l1 ? `(${l1.rows.length} rows)` : "missing"}</li>
            <li className={l2 ? "text-ink" : "text-ink-3"}>{l2 ? <Check size={16} className="inline text-credit mr-1" aria-hidden /> : null}level2.csv {l2 ? `(${l2.rows.length} questions)` : "missing"}</li>
          </ul>

          {demoShort && (
            <p className="mt-4 text-[14px] text-alert">
              This run needs about {items.length} bills and {questionCount} answers; demo access allows {remaining.bills} bills and {remaining.questions} questions today. Use your own key.
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {running ? (
              <Button variant="secondary" onClick={() => ctrl.current?.abort()} icon={<Square size={16} strokeWidth={2} aria-hidden />}>Cancel</Button>
            ) : (
              <Button size="lg" onClick={start} disabled={!ready || demoShort} icon={<Play {...ICON} aria-hidden />}>Start run</Button>
            )}
            {(running || result) && (
              <div className="flex-1 min-w-[220px]" aria-live="polite">
                <div className="h-2 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Run progress">
                  <div className="h-full bg-ink transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
                </div>
                <p className="mt-1 text-[13px] text-ink-2 num">
                  {Math.round(progress * 100)}% · {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} elapsed{l2 && ` · ${answered}/${questionCount} answers`}
                </p>
              </div>
            )}
          </div>
          {!running && !ready && conn.mode === "none" && <p className="mt-3 text-[13px] text-ink-3">You&apos;ll need your own OpenRouter key for a full run.</p>}
        </Card>

        {error && <ErrorPanel className="mt-4" message={error} />}

        {valid && result && (
          <Card className="mt-4 p-5 sm:p-6">
            <p className="font-semibold flex items-center gap-2"><Check size={20} className="text-credit" aria-hidden /> Both files validated: {result.report.validation && "level1Rows" in result.report.validation && `${result.report.validation.level1Rows} + ${result.report.validation.level2Rows} rows`}, no empty cells.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => download("level1.csv", new Blob([result.level1Csv], { type: "text/csv;charset=utf-8" }))} icon={<Download {...ICON} aria-hidden />}>Download level1.csv</Button>
              <Button variant="secondary" onClick={() => download("level2.csv", new Blob([result.level2Csv], { type: "text/csv;charset=utf-8" }))} icon={<Download {...ICON} aria-hidden />}>Download level2.csv</Button>
              <Button variant="secondary" onClick={zip} icon={<FileArchive {...ICON} aria-hidden />}>Download both (.zip)</Button>
            </div>
          </Card>
        )}

        {items.length > 0 && (
          <ul className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {items.map((it) => {
              const s = status[it.billId];
              const rep = byBill.get(it.billId);
              const facts = result?.facts.get(it.billId);
              const busy = s && ["reading", "checking", "answering"].includes(s.state);
              return (
                <li key={it.fileName}>
                  <button
                    disabled={!facts}
                    onClick={() => facts && router.push(`/bill?id=${facts.id}`)}
                    className={cx("w-full text-left rounded-[14px] border bg-surface p-2 transition-colors", s?.state === "error" ? "border-alert" : "border-line", facts && "hover:bg-surface-2")}
                  >
                    <span className="relative block h-28 rounded-[10px] overflow-hidden border border-line bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.preview} alt="" loading="lazy" className="w-full h-full object-cover object-top" />
                      {busy && <span className="scanline" aria-hidden />}
                    </span>
                    <span className="block mt-2 text-[13px] font-semibold num truncate">{it.billId}</span>
                    <span className={cx("flex items-center gap-1 text-[12px]", s?.state === "error" ? "text-alert" : s?.state === "done" ? "text-credit" : "text-ink-2")}>
                      {busy && <Loader2 size={12} className="animate-spin" aria-hidden />}
                      {s?.state === "error" && <CircleAlert size={12} aria-hidden />}
                      {statusText(s)}
                    </span>
                    {s?.state === "error" && <span className="block text-[11px] text-ink-2 mt-0.5 line-clamp-2">{s.message}</span>}
                    {rep?.checks && rep.checks.failedIds.length > 0 && <span className="block text-[11px] text-ink-3">Flagged: {rep.checks.failedIds.join(", ")}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {l2 && items.length > 0 && (() => {
          const c = level2Columns(l2.fields);
          const missing = [...new Set(l2.rows.map((r) => r[c.id]))].filter((id) => !items.some((i) => i.billId === id || i.billId.toLowerCase() === id.toLowerCase()));
          return missing.length ? <p className="mt-3 text-[13px] text-alert">No image for: {missing.join(", ")}. Those rows will say the image wasn&apos;t found.</p> : null;
        })()}
      </main>
    </>
  );
}
