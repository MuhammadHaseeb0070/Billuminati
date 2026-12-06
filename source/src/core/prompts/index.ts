/** Registry used by scripts/export-prompts.ts so prompts are readable without opening code. */
import { EXTRACT_SYSTEM_PROMPT, extractUserText, REPAIR_PROMPT } from "./extract";
import { REREAD_SYSTEM_PROMPT, rereadUserText } from "./reread";
import { answerSystemPrompt, CALCULATE_TOOL, REVISE_NUMBERS_PROMPT, FORCE_FINAL_PROMPT } from "./answer";
import { explainSystemPrompt, explainUserText } from "./explain";

export { EXTRACT_SYSTEM_PROMPT, extractUserText, REPAIR_PROMPT, REREAD_SYSTEM_PROMPT, rereadUserText };
export { answerSystemPrompt, CALCULATE_TOOL, REVISE_NUMBERS_PROMPT, FORCE_FINAL_PROMPT };
export { explainSystemPrompt, explainUserText };

export const PROMPT_DOCS: { file: string; title: string; body: string }[] = [
  {
    file: "extract.md",
    title: "Extraction (vision, JSON schema)",
    body: `## System\n\n\`\`\`text\n${EXTRACT_SYSTEM_PROMPT}\n\`\`\`\n\n## User message\n\nThe bill image (JPEG, long side ≤ 2000 px) plus:\n\n\`\`\`text\n${extractUserText("<KE|LESCO|IESCO|unknown>")}\n\`\`\`\n\n## Repair call (only if the JSON fails schema validation)\n\n\`\`\`text\n${REPAIR_PROMPT("<invalid JSON>", "<zod error list>")}\n\`\`\`\n`,
  },
  {
    file: "reread.md",
    title: "Targeted re-read (only when check C1, C2 or C5 fails)",
    body: `## System\n\n\`\`\`text\n${REREAD_SYSTEM_PROMPT}\n\`\`\`\n\n## User message\n\nThe same image plus:\n\n\`\`\`text\n${rereadUserText([{ field: "<field>", firstReading: "<value>" }], ["<failed check>"], ["<keys>"])}\n\`\`\`\n`,
  },
  {
    file: "answer.md",
    title: "Answers (chat and level2.csv)",
    body: `## System (chat mode, tools available)\n\n\`\`\`text\n${answerSystemPrompt("chat", "<Level 1 JSON, labels, history, other printed figures, checks, nulls, transcript>", "<precomputed metrics: name = value unit (formula)>", { tools: true })}\n\`\`\`\n\n## FORMAT line in csv mode\n\n\`\`\`text\nFORMAT: plain text, no markdown, no line breaks.\n\`\`\`\n\n## Tool\n\n\`\`\`json\n${JSON.stringify(CALCULATE_TOOL, null, 2)}\n\`\`\`\n\n## Number-audit revision\n\n\`\`\`text\n${REVISE_NUMBERS_PROMPT(["<n1>", "<n2>"])}\n\`\`\`\n\n## After 6 tool rounds\n\n\`\`\`text\n${FORCE_FINAL_PROMPT}\n\`\`\`\n`,
  },
  {
    file: "explain.md",
    title: "Line-item explainer (English / Urdu)",
    body: `## System (English)\n\n\`\`\`text\n${explainSystemPrompt("en")}\n\`\`\`\n\n## System (Urdu)\n\n\`\`\`text\n${explainSystemPrompt("ur")}\n\`\`\`\n\n## User message\n\n\`\`\`text\n${explainUserText("<label>", "<amount>", "charge", "<bill context>")}\n\`\`\`\n`,
  },
];
