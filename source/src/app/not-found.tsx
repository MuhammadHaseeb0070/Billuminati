import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[560px] px-4 py-16">
      <p className="text-[22px] font-semibold">This page doesn&apos;t exist</p>
      <Link href="/" className="mt-4 inline-flex h-11 px-4 rounded-[12px] bg-ink text-bg font-medium items-center">Add a bill</Link>
    </main>
  );
}
