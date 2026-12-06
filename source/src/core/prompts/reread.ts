/** Targeted re-read prompt (spec 4.4). Same image, only the suspect fields. */
export const REREAD_SYSTEM_PROMPT = `You read Pakistani electricity bills (K-Electric, LESCO, IESCO) from images and return JSON only.
Copy values exactly as printed, including CR, minus signs or brackets. Never calculate, round or guess.
Return null for anything not printed, blank, covered by a grey box, or unreadable.
Never return names, addresses, CNIC, account, reference, consumer or meter numbers.`;

export function rereadUserText(suspects: { field: string; firstReading: string }[], failedChecks: string[], keys: string[]): string {
  const list = suspects.map((s) => `- ${s.field}: first reading ${s.firstReading}`).join("\n");
  return `These fields may be misread:
${list}
Failed check(s): ${failedChecks.join("; ")}

Look again at only these fields and return them in the same format. If the first reading was right, return it unchanged.
Return a JSON object with exactly these keys: ${keys.join(", ")}.
Use the same shapes as before: amounts and readings are strings as printed (or null); "charges" is a list of {label, amount, type} in printed order.`;
}
