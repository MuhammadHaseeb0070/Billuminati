"use client";
import { Calculator, FileImage, ScanText, ShieldCheck } from "lucide-react";
import { useConnection, DEFAULT_MODEL } from "@/lib/connection";
import { REPO_URL } from "./Header";
import { Sheet } from "./Sheet";

const STEPS = [
  { icon: FileImage, title: "You add a bill", text: "A photo, scan or screenshot. It's resized in your browser first." },
  { icon: ScanText, title: "An AI vision model reads it", text: "It copies what's printed, exactly as printed, and leaves anything covered or unreadable empty." },
  { icon: ShieldCheck, title: "Code normalises and checks every number", text: "Plain code turns the text into amounts and dates, then checks that the bill adds up. It flags problems and never changes a value." },
  { icon: Calculator, title: "Answers use only your bill", text: "Every number in an answer comes from the bill or from a calculator, never from the model's head." },
];

export function HowItWorks({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { conn } = useConnection();
  const model = conn.mode === "byok" ? conn.model : DEFAULT_MODEL || "set by the owner";
  return (
    <Sheet open={open} onClose={onClose} title="How it works" width={560}>
      <ol className="space-y-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="shrink-0 w-10 h-10 rounded-full border border-line grid place-items-center text-ink-2">
              <s.icon size={20} strokeWidth={1.5} aria-hidden />
            </span>
            <div>
              <p className="font-semibold">
                <span className="num text-ink-3 mr-1.5">{i + 1}</span>
                {s.title}
              </p>
              <p className="text-ink-2 text-[14px]">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <dl className="mt-6 grid gap-3 text-[14px] border-t border-line pt-4">
        <div>
          <dt className="font-medium">Model</dt>
          <dd className="text-ink-2 num text-[13px] break-all">{model}</dd>
        </div>
        <div>
          <dt className="font-medium">Where your key goes</dt>
          <dd className="text-ink-2">With your own key, the browser talks to OpenRouter directly. With demo access, requests pass through this site's server, which holds a capped key.</dd>
        </div>
        <div>
          <dt className="font-medium">What is stored</dt>
          <dd className="text-ink-2">Bills, results and chats are kept only in this browser (IndexedDB). Nothing is stored on a server. OpenRouter and the chosen model provider process the image to read it.</dd>
        </div>
        <div>
          <dt className="font-medium">Personal details</dt>
          <dd className="text-ink-2">Names, addresses, CNIC, account, reference and meter numbers are never extracted, and are removed again from every answer.</dd>
        </div>
      </dl>
      <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-block mt-5 text-[14px] underline underline-offset-2 text-ink-2 hover:text-ink">
        Read the source on GitHub
      </a>
    </Sheet>
  );
}
