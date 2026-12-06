"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ConnectionProvider } from "@/lib/connection";
import { ToastProvider } from "./ui";
import { ConnectSheet } from "./ConnectSheet";
import { HowItWorks } from "./HowItWorks";

const UiCtx = createContext<{ openHow: () => void }>({ openHow: () => {} });
export const useUi = () => useContext(UiCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [how, setHow] = useState(false);
  return (
    <ConnectionProvider>
      <ToastProvider>
        <UiCtx.Provider value={{ openHow: () => setHow(true) }}>
          {children}
          <ConnectSheet />
          <HowItWorks open={how} onClose={() => setHow(false)} />
        </UiCtx.Provider>
      </ToastProvider>
    </ConnectionProvider>
  );
}
