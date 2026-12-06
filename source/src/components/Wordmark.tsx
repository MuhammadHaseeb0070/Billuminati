/** "billuminate" in Instrument Sans 600; the dot of the i is a small volt circle (spec 7.6). */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline font-semibold tracking-[-0.02em] text-[20px] leading-none ${className}`} aria-label="Billuminate">
      <span aria-hidden>b</span>
      <span aria-hidden className="relative inline-block">
        ı
        <span className="absolute left-1/2 -translate-x-1/2 -top-[0.08em] w-[0.26em] h-[0.26em] rounded-full bg-volt" />
      </span>
      <span aria-hidden>lluminate</span>
    </span>
  );
}
