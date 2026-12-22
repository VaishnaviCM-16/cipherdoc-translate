"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Download,
  FileText,
  History,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { MagicCard } from "@/components/ui/magic-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { decryptBlob, encryptBlob, generateKey } from "@/lib/crypto";
import {
  addTranslationHistory,
  clearTranslationHistory,
  getAllTranslationHistory,
  type HistoryEntry,
} from "@/lib/history";
import {
  extractPdfSegments,
  rebuildTranslatedPdf,
  type TranslatedSegment,
} from "@/lib/pdf";
import {
  LANGUAGE_LABELS,
  translateTexts,
  type SupportedLanguageCode,
} from "@/lib/translate";
import { cn } from "@/lib/utils";

type InputMode = "upload" | "paste";
type HistoryStatus = "idle" | "saved" | "failed" | "cleared";
type TranslationServiceStatus = "checking" | "ready" | "missing-key" | "offline";

type PipelineStage =
  | "idle"
  | "keygen"
  | "extract"
  | "translate"
  | "rebuild"
  | "encrypt"
  | "done"
  | "error";

interface TranslationOverrides {
  mode?: InputMode;
  text?: string;
  source?: SupportedLanguageCode;
  target?: SupportedLanguageCode;
}

interface TranslationServiceHealth {
  configured?: boolean;
}

interface ErasureReceipt {
  id: string;
  destroyedAt: number;
  historyEntriesShown: number;
}

const SAMPLE_ENGLISH_TEXT = `A privacy-conscious document workflow keeps the original file on your device while you review exactly what is sent for translation. A non-extractable AES-256-GCM key encrypts translated output before it is stored in this browser's IndexedDB.

Destroying the active memory key prevents this app from decrypting saved history for the rest of the session. Only extracted or pasted text crosses the network boundary to the translation service.`;

const LANGUAGES = (
  Object.entries(LANGUAGE_LABELS) as Array<[SupportedLanguageCode, string]>
).map(([code, label]) => ({ code, label }));

const MAX_UPLOAD_SIZE = 25 * 1024 * 1024;
const MAX_UPLOAD_SIZE_LABEL = "25 MB";
const MAX_TRANSLATION_BATCH_SIZE = 20;
const MAX_TRANSLATION_BATCH_CHARACTERS = 15_000;
const MAX_CONCURRENT_TRANSLATION_BATCHES = 3;

function createTranslationBatches<T extends { text: string }>(
  items: T[]
): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let batchCharacters = 0;

  for (const item of items) {
    if (item.text.length > MAX_TRANSLATION_BATCH_CHARACTERS) {
      throw new Error(
        `A text block is longer than ${MAX_TRANSLATION_BATCH_CHARACTERS.toLocaleString()} characters. Split that paragraph and try again.`
      );
    }

    if (
      batch.length >= MAX_TRANSLATION_BATCH_SIZE ||
      batchCharacters + item.text.length > MAX_TRANSLATION_BATCH_CHARACTERS
    ) {
      batches.push(batch);
      batch = [];
      batchCharacters = 0;
    }

    batch.push(item);
    batchCharacters += item.text.length;
  }

  if (batch.length > 0) batches.push(batch);
  return batches;
}

async function translateBatches<T extends { text: string }>(
  items: T[],
  source: SupportedLanguageCode,
  target: SupportedLanguageCode,
  onProgress: (completed: number) => void
): Promise<string[]> {
  const batches = createTranslationBatches(items);
  if (batches.length === 0) return [];

  const results: string[][] = new Array(batches.length);
  let nextBatchIndex = 0;
  let completed = 0;
  let hasFailed = false;
  let firstFailure: unknown;

  const worker = async () => {
    while (!hasFailed) {
      const batchIndex = nextBatchIndex++;
      if (batchIndex >= batches.length) return;

      const batch = batches[batchIndex];
      try {
        results[batchIndex] = await translateTexts(
          batch.map((item) => item.text),
          source,
          target
        );
      } catch (error) {
        if (!hasFailed) {
          hasFailed = true;
          firstFailure = error;
        }
        return;
      }

      completed += batch.length;
      onProgress(completed);
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(MAX_CONCURRENT_TRANSLATION_BATCHES, batches.length) },
      () => worker()
    )
  );

  if (hasFailed) throw firstFailure;
  return results.flat();
}

const PIPELINE_STEPS: {
  id: Exclude<PipelineStage, "idle" | "done" | "error">;
  label: string;
}[] = [
  { id: "keygen", label: "Generate AES-256-GCM memory key" },
  { id: "extract", label: "Parse input locally" },
  { id: "translate", label: "Translate via Gemini 3.5 Flash-Lite" },
  { id: "rebuild", label: "Build translated output" },
  { id: "encrypt", label: "Encrypt & save to IndexedDB" },
];

function getStepIndex(stage: PipelineStage): number {
  if (stage === "done") return PIPELINE_STEPS.length;
  return PIPELINE_STEPS.findIndex((step) => step.id === stage);
}

function isTextFile(file: File): boolean {
  return (
    file.type === "text/plain" || file.name.toLowerCase().endsWith(".txt")
  );
}

function isPdfFile(file: File): boolean {
  return (
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  );
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read text file contents."));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("Failed to read text file."));
    };
    reader.readAsText(file);
  });
}

function buildTranslatedFilename(
  originalName: string,
  targetLang: string,
  ext: "pdf" | "txt"
): string {
  const base = originalName.replace(/\.(pdf|txt)$/i, "");
  return `${base}.${targetLang}.translated.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Tool() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<InputMode>("upload");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);
  const [sourceLang, setSourceLang] = useState<SupportedLanguageCode>("en");
  const [targetLang, setTargetLang] = useState<SupportedLanguageCode>("es");

  const [memoryKey, setMemoryKey] = useState<CryptoKey | null>(null);
  const [keyDestroyed, setKeyDestroyed] = useState(false);
  const [destroyPulse, setDestroyPulse] = useState(0);
  const [erasureReceipt, setErasureReceipt] =
    useState<ErasureReceipt | null>(null);

  const [stage, setStage] = useState<PipelineStage>("idle");
  const [progressText, setProgressText] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [translatedBlob, setTranslatedBlob] = useState<Blob | null>(null);
  const [translatedFilename, setTranslatedFilename] = useState<string>("");
  const [previewOriginal, setPreviewOriginal] = useState<string>("");
  const [previewTranslated, setPreviewTranslated] = useState<string>("");
  const [previewSourceLang, setPreviewSourceLang] =
    useState<SupportedLanguageCode>("en");
  const [previewTargetLang, setPreviewTargetLang] =
    useState<SupportedLanguageCode>("es");
  const [copied, setCopied] = useState(false);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>("idle");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [serviceStatus, setServiceStatus] =
    useState<TranslationServiceStatus>("checking");

  const fetchTranslationHealth = useCallback(async () => {
    const response = await fetch("/api/translate", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const health = (await response.json()) as TranslationServiceHealth;
    if (typeof health.configured !== "boolean") {
      throw new Error("Translation health response is incomplete.");
    }
    return health.configured ? "ready" : "missing-key";
  }, []);

  const checkTranslationService = useCallback(async () => {
    setServiceStatus("checking");
    try {
      setServiceStatus(await fetchTranslationHealth());
    } catch {
      setServiceStatus("offline");
    }
  }, [fetchTranslationHealth]);

  useEffect(() => {
    let cancelled = false;
    void fetchTranslationHealth()
      .then((status) => {
        if (!cancelled) setServiceStatus(status);
      })
      .catch(() => {
        if (!cancelled) setServiceStatus("offline");
      });

    return () => {
      cancelled = true;
    };
  }, [fetchTranslationHealth]);

  const refreshHistory = useCallback(async () => {
    try {
      const items = await getAllTranslationHistory();
      setHistory(items);
      setHistoryError(null);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown IndexedDB error.";
      setHistoryError(`Could not load encrypted history: ${message}`);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getAllTranslationHistory()
      .then((items) => {
        if (!cancelled) setHistory(items);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          const message =
            error instanceof Error ? error.message : "Unknown IndexedDB error.";
          setHistoryError(`Could not load encrypted history: ${message}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    if (!isPdfFile(file) && !isTextFile(file)) {
      setErrorMessage("Please select a valid .pdf or .txt file.");
      return;
    }
    if (file.size > MAX_UPLOAD_SIZE) {
      setErrorMessage(
        `Files must be ${MAX_UPLOAD_SIZE_LABEL} or smaller. This limit protects browser memory during PDF rendering.`
      );
      return;
    }
    setSelectedFile(file);
    setErrorMessage(null);
    setTranslatedBlob(null);
    setTranslatedFilename("");
    setHistoryStatus("idle");
    if (stage === "done" || stage === "error") {
      setStage("idle");
      setProgressText("");
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    handleFileSelect(file);
  };

  const translatePlainTextFlow = async (
    rawText: string,
    baseName: string,
    src: SupportedLanguageCode,
    tgt: SupportedLanguageCode
  ) => {
    const paragraphs = rawText.split(/\r?\n\s*\r?\n/);
    const nonEmptyParagraphs = paragraphs
      .map((text, index) => ({ text, index }))
      .filter((paragraph) => paragraph.text.trim().length > 0);
    const translatedParagraphs = [...paragraphs];
    setProgressText(
      `Translating ${nonEmptyParagraphs.length} text blocks (up to ${MAX_CONCURRENT_TRANSLATION_BATCHES} requests at once)...`
    );
    const translations = await translateBatches(
      nonEmptyParagraphs,
      src,
      tgt,
      (completed) =>
        setProgressText(
          `Translated ${completed} of ${nonEmptyParagraphs.length} text blocks...`
        )
    );
    translations.forEach((translation, index) => {
      translatedParagraphs[nonEmptyParagraphs[index].index] = translation;
    });

    const joinedTranslated = translatedParagraphs.join("\n\n");
    setStage("rebuild");
    setProgressText("Creating translated .txt output...");

    const outputBlob = new Blob([joinedTranslated], {
      type: "text/plain;charset=utf-8",
    });

    return {
      outputBlob,
      outputName: buildTranslatedFilename(baseName, tgt, "txt"),
      originalPreview: rawText.trim(),
      translatedPreview: joinedTranslated.trim(),
      summaryText: `Translated ${nonEmptyParagraphs.length} text block${nonEmptyParagraphs.length === 1 ? "" : "s"}.`,
    };
  };

  const runTranslation = async (overrides?: TranslationOverrides) => {
    const activeMode = overrides?.mode ?? inputMode;
    const activeSource = overrides?.source ?? sourceLang;
    const activeTarget = overrides?.target ?? targetLang;
    const activeText = overrides?.text ?? pastedText;

    if (activeMode === "upload" && !selectedFile) {
      setErrorMessage("Upload a .pdf or .txt document before translating.");
      return;
    }
    if (activeMode === "paste" && !activeText.trim()) {
      setErrorMessage("Paste some text before translating.");
      return;
    }
    if (activeSource === activeTarget) {
      setErrorMessage("Source and target languages must be different.");
      return;
    }

    setErrorMessage(null);
    setHistoryError(null);
    setHistoryStatus("idle");
    setTranslatedBlob(null);
    setCopied(false);

    try {
      setStage("keygen");
      setProgressText("Generating non-extractable AES-256-GCM key...");
      const activeKey = memoryKey ?? (await generateKey());
      setMemoryKey(activeKey);
      setKeyDestroyed(false);
      setErasureReceipt(null);

      let outputBlob: Blob;
      let outputName: string;
      let originalPreview: string;
      let translatedPreview: string;
      let summaryText: string;

      if (activeMode === "paste") {
        setStage("extract");
        setProgressText("Preparing pasted text locally...");
        setStage("translate");
        ({
          outputBlob,
          outputName,
          originalPreview,
          translatedPreview,
          summaryText,
        } = await translatePlainTextFlow(
          activeText,
          "pasted-text.txt",
          activeSource,
          activeTarget
        ));
      } else if (selectedFile && isTextFile(selectedFile)) {
        setStage("extract");
        setProgressText("Reading plain text file locally...");
        const rawText = await readFileAsText(selectedFile);
        if (!rawText.trim()) {
          throw new Error("The selected .txt file is empty.");
        }
        setStage("translate");
        ({
          outputBlob,
          outputName,
          originalPreview,
          translatedPreview,
          summaryText,
        } = await translatePlainTextFlow(
          rawText,
          selectedFile.name,
          activeSource,
          activeTarget
        ));
      } else if (selectedFile) {
        setStage("extract");
        setProgressText("Extracting text blocks and coordinates locally...");
        const originalBytes = await selectedFile.arrayBuffer();
        const extracted = await extractPdfSegments(originalBytes);

        if (extracted.segments.length === 0) {
          throw new Error(
            "No extractable text segments were found in this PDF. Scanned image-only PDFs are not supported."
          );
        }

        setStage("translate");
        const total = extracted.segments.length;
        setProgressText(
          `Translating ${total} PDF segments (up to ${MAX_CONCURRENT_TRANSLATION_BATCHES} requests at once)...`
        );
        const translations = await translateBatches(
          extracted.segments,
          activeSource,
          activeTarget,
          (completed) =>
            setProgressText(`Translated ${completed} of ${total} PDF segments...`)
        );
        const translatedSegments: TranslatedSegment[] =
          extracted.segments.map((segment, index) => ({
            ...segment,
            translatedText: translations[index],
          }));

        setStage("rebuild");
        setProgressText("Rebuilding translated PDF in your browser...");
        outputBlob = await rebuildTranslatedPdf(
          originalBytes,
          extracted.pages,
          translatedSegments
        );
        outputName = buildTranslatedFilename(
          selectedFile.name,
          activeTarget,
          "pdf"
        );
        originalPreview = extracted.segments.map((s) => s.text).join("\n\n");
        translatedPreview = translatedSegments
          .map((s) => s.translatedText)
          .join("\n\n");
        summaryText = `Translated ${total} segment${total === 1 ? "" : "s"} across ${extracted.pages.length} page${extracted.pages.length === 1 ? "" : "s"}.`;
      } else {
        throw new Error("No input provided.");
      }

      setStage("encrypt");
      setProgressText("Encrypting translated output and storing in IndexedDB...");
      try {
        const encryptedPdfBlob = await encryptBlob(outputBlob, activeKey);
        await addTranslationHistory({
          filename: outputName,
          sourceLang: activeSource,
          targetLang: activeTarget,
          encryptedPdfBlob,
        });
        setHistoryStatus("saved");
        await refreshHistory();
      } catch (error) {
        setHistoryStatus("failed");
        const message =
          error instanceof Error ? error.message : "Unknown storage error.";
        setHistoryError(
          `Translation succeeded, but encrypted history could not be saved: ${message}`
        );
      }

      setTranslatedBlob(outputBlob);
      setTranslatedFilename(outputName);
      setPreviewOriginal(originalPreview);
      setPreviewTranslated(translatedPreview);
      setPreviewSourceLang(activeSource);
      setPreviewTargetLang(activeTarget);
      setStage("done");
      setProgressText(summaryText);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Translation failed.";
      setStage("error");
      setErrorMessage(message);
      setProgressText("");
    }
  };

  const handleTrySample = () => {
    setInputMode("paste");
    setPastedText(SAMPLE_ENGLISH_TEXT);
    setSourceLang("en");
    setTargetLang("es");
    void runTranslation({
      mode: "paste",
      text: SAMPLE_ENGLISH_TEXT,
      source: "en",
      target: "es",
    });
  };

  const handleDestroyKey = () => {
    if (!memoryKey) return;
    const destroyedAt = Date.now();
    setErasureReceipt({
      id: crypto.randomUUID(),
      destroyedAt,
      historyEntriesShown: history.length,
    });
    setMemoryKey(null);
    setKeyDestroyed(true);
    setDestroyPulse((count) => count + 1);
    setHistoryError(null);
    setHistoryStatus("idle");
    setTranslatedBlob(null);
    setTranslatedFilename("");
    setPreviewOriginal("");
    setPreviewTranslated("");
    setCopied(false);
    setSelectedFile(null);
    setPastedText("");
    setErrorMessage(null);
    setProgressText("");
    setStage("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDownloadErasureReceipt = () => {
    if (!erasureReceipt) return;
    const receipt = {
      format: "cipherdoc-erasure-receipt/v1",
      receiptId: erasureReceipt.id,
      event: "volatile-crypto-key-reference-released",
      timestamp: new Date(erasureReceipt.destroyedAt).toISOString(),
      algorithm: "AES-256-GCM",
      historyEntriesShownInApp: erasureReceipt.historyEntriesShown,
      result:
        "This app no longer holds the key required to decrypt the stored history.",
      limitations: [
        "This receipt is generated by the client and is not a signed or independent attestation.",
        "JavaScript cannot guarantee forensic zeroization of browser memory.",
        "Encrypted IndexedDB records remain stored until cleared separately.",
      ],
    };
    triggerBlobDownload(
      new Blob([JSON.stringify(receipt, null, 2)], {
        type: "application/json",
      }),
      `cipherdoc-erasure-receipt-${erasureReceipt.id}.json`
    );
  };

  const handleCopyTranslated = async () => {
    if (!previewTranslated) return;
    try {
      await navigator.clipboard.writeText(previewTranslated);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMessage("Clipboard write permission was denied by the browser.");
    }
  };

  const handleDownloadHistoryEntry = async (entry: HistoryEntry) => {
    if (!memoryKey) {
      setHistoryError("Key destroyed. Unreadable.");
      return;
    }

    setHistoryError(null);
    setDownloadingId(entry.id);
    try {
      const mimeType = entry.filename.toLowerCase().endsWith(".txt")
        ? "text/plain;charset=utf-8"
        : "application/pdf";
      const decryptedBlob = await decryptBlob(
        entry.encryptedPdfBlob,
        memoryKey,
        mimeType
      );
      triggerBlobDownload(decryptedBlob, entry.filename);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown decryption error.";
      setHistoryError(
        `Could not decrypt this item. It may belong to a previous session or its stored ciphertext may be damaged. ${message}`
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleClearHistory = async () => {
    setHistoryError(null);
    try {
      await clearTranslationHistory();
      setHistory([]);
      if (historyStatus === "saved") {
        setHistoryStatus("cleared");
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown IndexedDB error.";
      setHistoryError(`Could not clear encrypted history: ${message}`);
    }
  };

  const isRunning =
    stage !== "idle" && stage !== "done" && stage !== "error";
  const activeStepIndex = getStepIndex(stage);
  const canTranslate =
    !isRunning &&
    (inputMode === "upload"
      ? Boolean(selectedFile)
      : pastedText.trim().length > 0);

  return (
    <div className="workspace-frame mx-auto w-full max-w-5xl space-y-8">
      {/* Main Workspace Card */}
      <div className="rounded-2xl border border-zinc-800 bg-[#1b1d2b]/95 p-6 shadow-2xl shadow-black/50 backdrop-blur-sm sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium tracking-wider text-violet-400 uppercase">
              <Lock className="size-3.5" />
              Local PDF Processing · Encrypted History
            </div>
            <h3 className="mt-1 text-xl font-semibold text-zinc-100">
              Translate Documents or Text
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Original files stay in your browser. Extracted text is sent to
              Gemini through this app&apos;s server route.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-live="polite"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                serviceStatus === "ready"
                  ? "border-cyan-400/20 bg-cyan-400/5 text-cyan-200/90"
                  : serviceStatus === "checking"
                    ? "border-zinc-700 bg-[#202232] text-zinc-400"
                    : "border-zinc-500/30 bg-zinc-500/10 text-zinc-300"
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  serviceStatus === "ready"
                    ? "bg-cyan-300/80"
                    : serviceStatus === "checking"
                      ? "bg-zinc-500"
                      : "bg-zinc-400"
                )}
              />
              {serviceStatus === "ready"
                ? "Gemini key configured"
                : serviceStatus === "checking"
                  ? "Checking translation route"
                  : serviceStatus === "missing-key"
                    ? "Gemini key not configured"
                    : "Translation route offline"}
            </span>
            <motion.span
              key={memoryKey ? "active" : `destroyed-${destroyPulse}`}
              initial={{ scale: 0.94, opacity: 0.7 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 20 }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                memoryKey
                  ? "border-violet-500/30 bg-violet-500/10 text-violet-300"
                  : "border-red-900/50 bg-red-950/30 text-zinc-300"
              )}
            >
              <KeyRound className="size-3.5" />
              {memoryKey ? "AES-256 Key Active in RAM" : "No Key in Memory"}
            </motion.span>

            <motion.div
              key={destroyPulse}
              animate={
                destroyPulse > 0
                  ? {
                      x: [0, -5, 5, -3, 3, 0],
                      scale: [1, 1.05, 0.97, 1],
                    }
                  : undefined
              }
              transition={{ duration: 0.4 }}
            >
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleDestroyKey}
                disabled={isRunning || !memoryKey}
                className="gap-1.5 border border-red-900/70 bg-red-950/80 text-zinc-200 shadow-none hover:border-red-800 hover:bg-red-900/70"
              >
                <ShieldAlert className="size-3.5" />
                Destroy Key
              </Button>
            </motion.div>
          </div>
        </div>

        {serviceStatus === "missing-key" && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-500/30 bg-zinc-500/10 px-3.5 py-2.5 text-xs text-zinc-200"
          >
            <span>
              Add <code>GEMINI_API_KEY</code> to the root{" "}
              <code>.env.local</code> file and restart locally, or set it in
              Vercel&apos;s Environment Variables and redeploy.
            </span>
            <button
              type="button"
              onClick={() => void checkTranslationService()}
              className="font-semibold underline underline-offset-2"
            >
              Check again
            </button>
          </div>
        )}
        {serviceStatus === "offline" && (
          <p
            role="status"
            className="mb-5 rounded-lg border border-zinc-500/30 bg-zinc-500/10 px-3.5 py-2.5 text-xs text-zinc-200"
          >
            CipherDoc&apos;s translation route is unreachable. Start the app
            with <code>npm run dev</code> or verify that the deployed Next.js
            server is healthy.
            <button
              type="button"
              onClick={() => void checkTranslationService()}
              className="ml-2 font-semibold underline underline-offset-2"
            >
              Retry connection
            </button>
          </p>
        )}

        <AnimatePresence>
          {keyDestroyed && !memoryKey && erasureReceipt && (
            <motion.div
              initial={{ opacity: 0, y: -10, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: -10, height: 0 }}
              transition={{ duration: 0.28 }}
              role="status"
              className="mb-6 overflow-hidden"
            >
              <div className="flex flex-col gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-violet-200 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-violet-400" />
                  <div>
                    <p className="font-medium text-violet-100">
                      Key reference released
                    </p>
                    <p className="mt-0.5 text-violet-200/80">
                      This app can no longer decrypt its encrypted history.
                      {` The history list showed ${erasureReceipt.historyEntriesShown} ${erasureReceipt.historyEntriesShown === 1 ? "entry" : "entries"}.`}
                    </p>
                    <p className="mt-1 text-xs text-violet-200/70">
                      Receipt {erasureReceipt.id} ·{" "}
                      {new Date(erasureReceipt.destroyedAt).toLocaleString()}
                      . Browser memory is not forensically zeroized; encrypted
                      IndexedDB records remain until cleared.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadErasureReceipt}
                  className="shrink-0 gap-1.5 border-violet-500/30 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20 hover:text-white"
                >
                  <Download className="size-3.5" />
                  Save receipt
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Input Mode Tabs + Try Sample Action */}
        <Tabs
          value={inputMode}
          onValueChange={(value) => {
            setInputMode(value as InputMode);
            setErrorMessage(null);
          }}
          className="w-full"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <TabsList className="border border-zinc-800 bg-[#232536]/90 p-1">
              <TabsTrigger
                value="upload"
                className="gap-1.5 px-3 text-zinc-400 data-active:bg-violet-500/15 data-active:text-violet-100"
              >
                <Upload className="size-3.5" />
                Upload File
              </TabsTrigger>
              <TabsTrigger
                value="paste"
                className="gap-1.5 px-3 text-zinc-400 data-active:bg-violet-500/15 data-active:text-violet-100"
              >
                <Type className="size-3.5" />
                Paste Text
              </TabsTrigger>
            </TabsList>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTrySample}
              disabled={isRunning}
              className="gap-1.5 border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20 hover:text-violet-200"
            >
              <Sparkles className="size-3.5" />
              Try Sample
            </Button>
          </div>

          <TabsContent value="upload" className="mt-0">
            <motion.div
              whileHover={{ scale: 1.01 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="rounded-xl"
            >
              <MagicCard
                className="rounded-xl"
                gradientSize={260}
                gradientFrom="#8b7aa8"
                gradientTo="#647d91"
                gradientColor="#29243a"
                gradientOpacity={0.28}
              >
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={cn(
                    "group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center transition-colors",
                    isDragging
                      ? "border-violet-700 bg-violet-500/10"
                      : "border-zinc-800/80 bg-[#1e2030]/65 hover:border-violet-500/40"
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,.pdf,text/plain,.txt"
                    className="hidden"
                    onChange={(event) => {
                      handleFileSelect(event.target.files?.[0] ?? null);
                      event.currentTarget.value = "";
                    }}
                  />
                  <div className="mb-3 flex size-12 items-center justify-center rounded-full border border-zinc-800 bg-[#202232] text-zinc-300 transition-colors group-hover:border-violet-500/40 group-hover:text-zinc-100">
                    {selectedFile ? (
                      <FileText className="size-5 text-violet-400" />
                    ) : (
                      <Upload className="size-5" />
                    )}
                  </div>
                  {selectedFile ? (
                    <>
                      <p className="text-sm font-medium text-zinc-100">
                        {selectedFile.name}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        {(selectedFile.size / 1024).toFixed(1)} KB — Click or
                        drop to replace
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-zinc-200">
                        Drag & drop your PDF or TXT file here, or click to
                        browse
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Up to {MAX_UPLOAD_SIZE_LABEL}. PDFs stay on your device;
                        extracted text is sent to Gemini. Scanned PDFs need OCR
                        and are not supported yet.
                      </p>
                    </>
                  )}
                </div>
              </MagicCard>
            </motion.div>
          </TabsContent>

          <TabsContent value="paste" className="mt-0">
            <div className="space-y-2">
              <Textarea
                value={pastedText}
                onChange={(event) => setPastedText(event.target.value)}
                disabled={isRunning}
                placeholder="Paste or type text here to translate with Gemini and save an encrypted .txt copy in your local history..."
                className="min-h-44 resize-y border-zinc-800 bg-[#202232]/75 p-4 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20"
              />
              <p className="text-right text-xs text-zinc-500">
                {pastedText.length} characters
              </p>
            </div>
          </TabsContent>
        </Tabs>

        {/* Language Controls & Translate Action */}
        <div className="mt-6 grid gap-4 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
          <div>
            <label
              htmlFor="source-lang"
              className="mb-1.5 block text-xs font-medium text-zinc-400"
            >
              Source Language
            </label>
            <select
              id="source-lang"
              value={sourceLang}
              onChange={(event) =>
                setSourceLang(event.target.value as SupportedLanguageCode)
              }
              disabled={isRunning}
              className="h-10 w-full rounded-lg border border-zinc-800 bg-[#202232] px-3 text-sm text-zinc-100 outline-none focus:border-zinc-600"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <div className="hidden h-10 items-center justify-center text-zinc-500 sm:flex">
            <ArrowRight className="size-4" />
          </div>

          <div>
            <label
              htmlFor="target-lang"
              className="mb-1.5 block text-xs font-medium text-zinc-400"
            >
              Target Language
            </label>
            <select
              id="target-lang"
              value={targetLang}
              onChange={(event) =>
                setTargetLang(event.target.value as SupportedLanguageCode)
              }
              disabled={isRunning}
              className="h-10 w-full rounded-lg border border-zinc-800 bg-[#202232] px-3 text-sm text-zinc-100 outline-none focus:border-zinc-600"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            onClick={() => void runTranslation()}
            disabled={!canTranslate}
            className="h-10 border border-violet-400/25 bg-violet-500/15 px-6 text-violet-100 shadow-none hover:bg-violet-500/25"
          >
            <span className="inline-flex items-center gap-2">
              {isRunning ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Translating...
                </>
              ) : (
                "Translate"
              )}
            </span>
          </Button>
        </div>

        {/* Animated Progress Pipeline */}
        <AnimatePresence>
          {stage !== "idle" && (
            <motion.div
              key="pipeline"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3 }}
              className="mt-6 rounded-xl border border-zinc-800/90 bg-[#202232]/75 p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-300">
                  Pipeline Progress
                </span>
                {progressText && (
                  <span className="text-zinc-400">{progressText}</span>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-5">
                {PIPELINE_STEPS.map((step, index) => {
                  const isComplete = activeStepIndex > index;
                  const isCurrent = activeStepIndex === index && isRunning;
                  const isFailed =
                    activeStepIndex === index && stage === "error";

                  return (
                    <div
                      key={step.id}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                        isComplete &&
                          "border-violet-500/30 bg-violet-500/10 text-violet-300",
                        isCurrent &&
                          "border-violet-500/40 bg-violet-500/10 text-violet-200",
                        isFailed &&
                          "border-red-900/60 bg-red-950/30 text-zinc-300",
                        !isComplete &&
                          !isCurrent &&
                          !isFailed &&
                          "border-zinc-800 bg-[#171925]/80 text-zinc-500"
                      )}
                    >
                      {isComplete ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-violet-400" />
                      ) : isCurrent ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-violet-400" />
                      ) : (
                        <span className="flex size-3.5 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                          {index + 1}
                        </span>
                      )}
                      <span className="leading-tight">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Error Output */}
        <AnimatePresence>
          {errorMessage && (
            <motion.div
              key="error"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              role="alert"
              className="mt-5 flex items-start gap-3 rounded-xl border border-red-900/60 bg-red-950/30 p-4 text-sm text-zinc-300"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-zinc-300" />
              <p>{errorMessage}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Unencrypted Download Banner */}
        <AnimatePresence>
          {translatedBlob && stage === "done" && (
            <motion.div
              key="download-banner"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3 }}
              className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4"
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="size-5 shrink-0 text-violet-400" />
                <div>
                  <p className="text-sm font-medium text-violet-200">
                    Translation ready: {translatedFilename}
                  </p>
                  <p className="text-xs text-violet-300/75">
                    {historyStatus === "saved"
                      ? "An encrypted copy was saved to your local IndexedDB history."
                      : historyStatus === "cleared"
                        ? "Encrypted history was cleared. You can still download this translation."
                        : "Encrypted history could not be saved. Download the translated file to keep a copy."}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={() =>
                  triggerBlobDownload(translatedBlob, translatedFilename)
                }
                className="gap-2 border border-zinc-700 bg-[#2a2c3c] text-zinc-200 hover:bg-zinc-700 hover:text-white"
              >
                <Download className="size-4" />
                Download {translatedFilename.endsWith(".txt") ? "TXT" : "PDF"}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Side-by-Side Preview */}
      <AnimatePresence>
        {stage === "done" && previewTranslated && (
          <motion.div
            key="side-by-side-preview"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.35 }}
            className="rounded-2xl border border-zinc-800 bg-[#1b1d2b]/95 p-6 sm:p-8"
          >
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium tracking-wider text-violet-400 uppercase">
                  Side-by-Side Preview
                </p>
                <h4 className="mt-0.5 text-base font-semibold text-zinc-100">
                  Original vs. Translated Text
                </h4>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyTranslated()}
                className="gap-1.5 border-zinc-700 bg-[#202232] text-zinc-200 hover:bg-[#2a2c3c] hover:text-zinc-100"
              >
                {copied ? (
                  <>
                    <Check className="size-3.5 text-violet-400" />
                    Copied!
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="size-3.5" />
                    Copy to Clipboard
                  </>
                )}
              </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 bg-[#202232]/70 p-4">
                <p className="mb-2 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                  Original Text ({LANGUAGE_LABELS[previewSourceLang]})
                </p>
                <pre className="max-h-80 overflow-y-auto font-sans text-sm leading-relaxed whitespace-pre-wrap text-zinc-300">
                  {previewOriginal}
                </pre>
              </div>

              <div className="rounded-xl border border-violet-500/25 bg-violet-950/10 p-4">
                <p className="mb-2 text-xs font-semibold tracking-wider text-violet-400 uppercase">
                  Translated Text ({LANGUAGE_LABELS[previewTargetLang]})
                </p>
                <pre className="max-h-80 overflow-y-auto font-sans text-sm leading-relaxed whitespace-pre-wrap text-zinc-100">
                  {previewTranslated}
                </pre>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Encrypted Local History Card */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="rounded-2xl border border-zinc-800 bg-[#1b1d2b]/95 p-6 sm:p-8"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="size-4 text-zinc-400" />
            <h4 className="text-base font-semibold text-zinc-100">
              Encrypted Local History
            </h4>
            <span className="rounded-full bg-[#202232] px-2 py-0.5 text-xs text-zinc-400">
              {history.length}
            </span>
          </div>

          {history.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearHistory}
              className="gap-1.5 border-zinc-800 text-zinc-300 hover:bg-[#202232] hover:text-zinc-100"
            >
              <Trash2 className="size-3.5" />
              Clear History
            </Button>
          )}
        </div>

        <AnimatePresence>
          {historyError && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mb-4 rounded-lg border border-zinc-500/30 bg-zinc-500/10 px-3.5 py-2.5 text-xs text-zinc-300"
            >
              {historyError}
            </motion.div>
          )}
        </AnimatePresence>

        {history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-800/80 bg-[#1c1e2d]/60 p-6 text-center text-sm text-zinc-500">
            No encrypted translations stored in IndexedDB yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800/80 bg-[#1e2030]/65">
            <AnimatePresence initial={false}>
              {history.map((entry) => (
                <motion.li
                  key={entry.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22 }}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-200">
                      {entry.filename}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                      <span className="uppercase">
                        {entry.sourceLang} → {entry.targetLang}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3" />
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {memoryKey ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={downloadingId === entry.id}
                      onClick={() => handleDownloadHistoryEntry(entry)}
                      className="gap-1.5"
                    >
                      {downloadingId === entry.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Download className="size-3.5" />
                      )}
                      Decrypt & Download
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-red-900/50 bg-red-950/30 px-2.5 py-1 text-xs font-medium text-zinc-300">
                      <Lock className="size-3" />
                      Key destroyed. Unreadable.
                    </span>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </motion.div>
    </div>
  );
}
