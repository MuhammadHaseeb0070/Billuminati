"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppError, toAppError } from "@/core/errors";
import { extractBill, extractionProblem, type ExtractStage } from "@/core/extract";
import type { BillFacts } from "@/core/schema";
import { useConnection } from "@/lib/connection";
import { billStore, type BillRecord } from "@/lib/store";

/** In-flight extractions survive remounts (StrictMode, navigation back and forth). */
const inflight = new Map<string, { promise: Promise<BillFacts>; ctrl: AbortController; stage: ExtractStage; listeners: Set<(s: ExtractStage) => void> }>();

export type BillState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "unread"; record: BillRecord }
  | { kind: "needs-connect"; record: BillRecord }
  | { kind: "reading"; record: BillRecord; stage: ExtractStage }
  | { kind: "error"; record: BillRecord; error: AppError }
  | { kind: "ready"; record: BillRecord; facts: BillFacts; problem: AppError | null };

export function useBill(id: string) {
  const { getClient, ready: connReady, conn } = useConnection();
  const [state, setState] = useState<BillState>({ kind: "loading" });
  const [accepted, setAccepted] = useState(false);
  const recordRef = useRef<BillRecord | null>(null);

  const run = useCallback(
    async (record: BillRecord) => {
      let job = inflight.get(record.id);
      if (!job) {
        let client;
        try {
          client = getClient("bill");
        } catch (e) {
          setState({ kind: "error", record, error: toAppError(e) });
          return;
        }
        if (!client) {
          setState({ kind: "needs-connect", record });
          return;
        }
        const ctrl = new AbortController();
        const listeners = new Set<(s: ExtractStage) => void>();
        const j: { ctrl: AbortController; listeners: Set<(s: ExtractStage) => void>; stage: ExtractStage; promise: Promise<BillFacts> } = {
          ctrl,
          listeners,
          stage: "reading",
          promise: Promise.resolve(null as unknown as BillFacts),
        };
        j.promise = extractBill({
          imageDataUrl: record.imageDataUrl!,
          imageHash: record.id,
          fileName: record.fileName,
          client,
          signal: ctrl.signal,
          onStage: (s) => {
            j.stage = s;
            listeners.forEach((l) => l(s));
          },
        });
        job = j;
        inflight.set(record.id, j);
        j.promise
          .then(async (facts) => {
            const latest = (await billStore.get(record.id)) ?? record;
            await billStore.put({ ...latest, facts });
          })
          .catch(() => {})
          .finally(() => inflight.delete(record.id));
      }
      const onStage = (s: ExtractStage) => setState({ kind: "reading", record, stage: s });
      job.listeners.add(onStage);
      setState({ kind: "reading", record, stage: job.stage });
      try {
        const facts = await job.promise;
        const rec = { ...record, facts };
        recordRef.current = rec;
        setState({ kind: "ready", record: rec, facts, problem: extractionProblem(facts) });
      } catch (e) {
        const err = toAppError(e);
        if (err.code === "aborted") return;
        setState({ kind: "error", record, error: err });
      } finally {
        job.listeners.delete(onStage);
      }
    },
    [getClient],
  );

  useEffect(() => {
    if (!connReady) return;
    let alive = true;
    billStore.get(id).then((record) => {
      if (!alive) return;
      if (!record) return setState({ kind: "missing" });
      recordRef.current = record;
      if (record.facts) setState({ kind: "ready", record, facts: record.facts, problem: extractionProblem(record.facts) });
      // Never call the AI on its own: wait for "Read this bill", unless a read is already in flight.
      else if (record.imageDataUrl && inflight.has(record.id)) run(record);
      else if (record.imageDataUrl) setState({ kind: "unread", record });
      else setState({ kind: "error", record, error: new AppError("image_decode") });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, connReady]);

  const retry = useCallback(() => {
    const r = recordRef.current;
    if (r) run({ ...r, facts: undefined });
  }, [run]);

  /** The only way a read starts: the user presses "Read this bill". */
  const start = useCallback(() => {
    const r = recordRef.current;
    if (r) run({ ...r, facts: undefined });
  }, [run]);

  const cancel = useCallback(() => {
    inflight.get(id)?.ctrl.abort();
    inflight.delete(id);
    const r = recordRef.current;
    if (r) setState({ kind: "unread", record: r });
  }, [id]);

  return { state, start, retry, cancel, accepted, accept: () => setAccepted(true), connected: conn.mode !== "none" };
}
