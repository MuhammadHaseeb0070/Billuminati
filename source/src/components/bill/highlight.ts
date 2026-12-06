/** Chips in the chat point at rows in the bill view: scroll there and flash the row. */
export function highlightSource(id: string): void {
  const el = document.querySelector<HTMLElement>(`[data-source="${CSS.escape(id)}"]`);
  if (!el) return;
  const details = el.closest("details");
  if (details && !details.open) details.open = true;
  el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  el.classList.remove("source-flash");
  void el.offsetWidth;
  el.classList.add("source-flash");
}
