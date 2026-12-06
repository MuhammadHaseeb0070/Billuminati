/** IndexedDB persistence (idb-keyval). Bills, chats and explanations live only in this browser. */
import { createStore, del, entries, get, set, clear } from "idb-keyval";
import type { BillFacts } from "@/core/schema";
import type { Source, ToolStep } from "@/core/answer";

export interface BillRecord {
  id: string;
  fileName: string;
  imageDataUrl?: string; // uploads
  imageUrl?: string; // samples (public/)
  facts?: BillFacts;
  sample?: boolean;
  createdAt: string;
}

export interface ChatMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: ToolStep[];
  sources?: Source[];
  audit?: { unsupported: string[]; revised: boolean; stillUnsupported: string[] };
  error?: { code: string; message: string; action: string };
  createdAt: string;
}

const isBrowser = typeof indexedDB !== "undefined";
const bills = isBrowser ? createStore("billuminate", "bills") : undefined;
const chats = isBrowser ? createStore("billuminate-chats", "chats") : undefined;
const explain = isBrowser ? createStore("billuminate-explain", "explain") : undefined;

export const billStore = {
  get: (id: string) => get<BillRecord>(id, bills),
  put: (r: BillRecord) => set(r.id, r, bills),
  delete: async (id: string) => {
    await del(id, bills);
    await del(id, chats);
  },
  list: async (): Promise<BillRecord[]> => {
    const all = await entries<string, BillRecord>(bills);
    return all.map(([, v]) => v).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
};

export const chatStore = {
  get: async (id: string) => (await get<ChatMessageRecord[]>(id, chats)) ?? [],
  put: (id: string, msgs: ChatMessageRecord[]) => set(id, msgs, chats),
  clear: (id: string) => del(id, chats),
};

export const explainStore = {
  get: (key: string) => get<string>(key, explain),
  put: (key: string, text: string) => set(key, text, explain),
};

export async function clearAllData(): Promise<void> {
  await Promise.all([clear(bills), clear(chats), clear(explain)]);
  try {
    localStorage.removeItem("billuminate.key");
    sessionStorage.clear();
  } catch {}
}

export const imageSrc = (r: BillRecord) => r.imageDataUrl ?? r.imageUrl ?? "";
