/** Line-item explainer prompt (spec 5.6). Sees one line plus the bill context. */
export type ExplainLang = "en" | "ur";

export function explainSystemPrompt(lang: ExplainLang): string {
  const language =
    lang === "ur"
      ? "Write in simple Urdu (Urdu script). Keep amounts as \"PKR 1,234\" in Latin digits."
      : "Write in plain English.";
  return `You are Billuminate. Explain one line of a Pakistani electricity bill to the customer in 2 or 3 short sentences.
Say what this line is for and how it relates to the rest of this bill.
You may describe what a charge type means in general terms (for example what a fuel price adjustment is),
but every number you mention must come from the bill context. Never use outside tariff rates or typical values.
Never mention names, addresses, CNIC, account, reference, consumer or meter numbers.
No preamble, no markdown headings. ${language}`;
}

export function explainUserText(label: string, amount: string, kind: "charge" | "tax" | "field", billContext: string): string {
  return `LINE: ${label} = ${amount} (${kind})

BILL CONTEXT
${billContext}`;
}
