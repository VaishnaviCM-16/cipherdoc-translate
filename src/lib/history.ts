import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { EncryptedData } from "@/lib/crypto";

export interface HistoryEntry {
  id: string;
  filename: string;
  sourceLang: string;
  targetLang: string;
  timestamp: number;
  encryptedPdfBlob: EncryptedData;
}

interface CipherDocDB extends DBSchema {
  translations: {
    key: string;
    value: HistoryEntry;
    indexes: { "by-timestamp": number };
  };
}

const DB_NAME = "cipherdoc-translate";
const DB_VERSION = 1;
const STORE_NAME = "translations";

let dbPromise: Promise<IDBPDatabase<CipherDocDB>> | null = null;

function getDatabase(): Promise<IDBPDatabase<CipherDocDB>> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is only available in the browser.");
  }

  if (!dbPromise) {
    dbPromise = openDB<CipherDocDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("by-timestamp", "timestamp");
        }
      },
    });
  }

  return dbPromise;
}

/**
 * Adds an encrypted translation record to the IndexedDB `translations` store.
 */
export async function addTranslationHistory(
  entry: Omit<HistoryEntry, "id" | "timestamp"> &
    Partial<Pick<HistoryEntry, "id" | "timestamp">>
): Promise<HistoryEntry> {
  const db = await getDatabase();
  const record: HistoryEntry = {
    id: entry.id ?? crypto.randomUUID(),
    filename: entry.filename,
    sourceLang: entry.sourceLang,
    targetLang: entry.targetLang,
    timestamp: entry.timestamp ?? Date.now(),
    encryptedPdfBlob: entry.encryptedPdfBlob,
  };

  await db.put(STORE_NAME, record);
  return record;
}

/**
 * Retrieves all stored encrypted translation records, newest first.
 */
export async function getAllTranslationHistory(): Promise<HistoryEntry[]> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return [];
  }
  const db = await getDatabase();
  const items = await db.getAll(STORE_NAME);
  return items.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Deletes all records from the IndexedDB `translations` store.
 */
export async function clearTranslationHistory(): Promise<void> {
  const db = await getDatabase();
  await db.clear(STORE_NAME);
}
