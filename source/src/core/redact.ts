/** PII guard applied to every output: JSON labels, transcript, answers, explanations. */

const PII_LABEL =
  /(?<!(?:tariff|bill|month|file|model)\s)\b(name|customer name|consumer name|father'?s? ?(?:\/ ?husband'?s? )?name|s\/o|d\/o|w\/o|address|cnic|nic no\.?|consumer (?:id|no\.?|number)|customer (?:id|no\.?|number)|account (?:id|no\.?|number)|a\/c no\.?|reference (?:no\.?|number)|ref\.? ?no\.?|meter (?:no\.?|number|serial)|contract (?:account|no\.?)|mobile(?: no\.?)?|phone(?: no\.?)?|email)\s*[:#\-–][ \t]*(?![ \t]|\[(?:REDACTED|hidden)\])([^\n|;]+)/gi;

export const HIDDEN = "[hidden]";

export function redact(text: string, knownPii: string[] = []): string {
  if (!text) return text;
  let out = text;
  // CNIC 12345-1234567-1
  out = out.replace(/\b\d{5}-\d{7}-\d\b/g, HIDDEN);
  // LESCO/IESCO style reference: 14 digits in 2-5-7 groups, optional trailing letter
  out = out.replace(/\b\d{2}[ -]\d{5}[ -]\d{7}(?:[ -]?[A-Z]\b)?/g, HIDDEN);
  // Pakistani mobile numbers 03xx-xxxxxxx
  out = out.replace(/\b(?:\+92|0)3\d{2}[- ]?\d{7}\b/g, HIDDEN);
  // any run of 10+ digits (account, consumer, reference, meter numbers)
  out = out.replace(/\d{10,}/g, HIDDEN);
  // emails
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, HIDDEN);
  // values sitting next to PII labels
  out = out.replace(PII_LABEL, (_m, label: string) => `${label}: ${HIDDEN}`);
  // values the caller knows are PII
  for (const v of knownPii) {
    const t = v.trim();
    if (t.length >= 4) out = out.split(t).join(HIDDEN);
  }
  return out;
}

/** Redact every string inside a JSON-like value (labels, notes, other_printed). */
export function redactDeep<T>(value: T, knownPii: string[] = []): T {
  if (typeof value === "string") return redact(value, knownPii) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, knownPii)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, knownPii);
    return out as T;
  }
  return value;
}
