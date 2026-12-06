/** Line-item explainer (stretch S1): 2–3 sentences, English or Urdu, numbers only from the bill. */
import { buildBillContext } from "./context";
import { chat, type LlmClient } from "./llm";
import { explainSystemPrompt, explainUserText, type ExplainLang } from "./prompts/explain";
import { redact } from "./redact";
import type { BillFacts } from "./schema";

export type { ExplainLang };

export async function explainLine(opts: {
  facts: BillFacts;
  label: string;
  amount: string;
  kind: "charge" | "tax" | "field";
  lang: ExplainLang;
  client: LlmClient;
  signal?: AbortSignal;
  onToken?: (d: string) => void;
}): Promise<string> {
  const res = await chat(
    opts.client,
    {
      model: opts.client.answerModel || opts.client.model,
      temperature: 0.2,
      max_tokens: 400,
      messages: [
        { role: "system", content: explainSystemPrompt(opts.lang) },
        { role: "user", content: explainUserText(opts.label, opts.amount, opts.kind, buildBillContext(opts.facts)) },
      ],
    },
    { signal: opts.signal, onToken: opts.onToken, purpose: "explain" },
  );
  return redact(res.content.trim());
}
