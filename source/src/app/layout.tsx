import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono, Noto_Nastaliq_Urdu } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"], display: "swap", preload: true });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], display: "swap", preload: false });
const nastaliq = Noto_Nastaliq_Urdu({ variable: "--font-nastaliq", subsets: ["arabic"], weight: ["400", "600"], display: "swap", preload: false });

export const metadata: Metadata = {
  title: { default: "Billuminate: your bijli bill, finally makes sense", template: "%s · Billuminate" },
  description: "Read a K-Electric, LESCO or IESCO electricity bill from a photo and ask anything about it in plain language.",
  applicationName: "Billuminate",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F5F0" },
    { media: "(prefers-color-scheme: dark)", color: "#0E0F12" },
  ],
};

// Sets data-theme before paint: saved choice, else the system setting.
const themeScript = `(function(){try{var t=localStorage.getItem("billuminate.theme");if(!t){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${instrument.variable} ${jetbrains.variable} ${nastaliq.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:bg-surface focus:px-3 focus:py-2 focus:rounded-lg">
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
