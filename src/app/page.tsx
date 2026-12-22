"use client";

import { motion, useScroll, useTransform } from "framer-motion";
import {
  ArrowDown,
  ArrowRight,
  Check,
  FileText,
  Globe2,
  Languages,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { useRef } from "react";

import { Tool } from "@/components/Tool";
import { LANGUAGE_LABELS } from "@/lib/translate";

const WORKFLOW = [
  {
    number: "01",
    title: "Bring a document",
    description:
      "Choose a PDF or TXT file, or paste text. Your original file is opened and processed in this browser.",
    icon: FileText,
  },
  {
    number: "02",
    title: "Translate with context",
    description:
      "Pick a source and target language. Extracted or pasted text is sent securely to the configured translation service.",
    icon: Languages,
  },
  {
    number: "03",
    title: "Keep what matters",
    description:
      "Review the result, download a translated copy, and optionally keep an encrypted version in this browser.",
    icon: LockKeyhole,
  },
] as const;

const LANGUAGE_NAMES = Object.values(LANGUAGE_LABELS);

export default function HomePage() {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: pageRef,
    offset: ["start start", "end end"],
  });
  const heroY = useTransform(scrollYProgress, [0, 0.18], [0, -22]);

  return (
    <div ref={pageRef} className="site-shell min-h-screen">
      <div
        aria-hidden="true"
        className="scroll-progress-track fixed inset-x-0 top-0 z-50"
        style={{
          height: 3,
          pointerEvents: "none",
          backgroundColor: "rgba(91, 48, 47, 0.14)",
        }}
      >
        <motion.div
          style={{
            scaleX: scrollYProgress,
            position: "relative",
            height: "100%",
            transformOrigin: "left center",
            borderRadius: "0 999px 999px 0",
            background: "linear-gradient(90deg, #681429, #92263a 72%, #d08577)",
            boxShadow: "0 1px 5px rgba(105, 20, 39, 0.32)",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: "50%",
              right: 0,
              width: 6,
              height: 6,
              transform: "translate(50%, -50%)",
              border: "1px solid #9a3543",
              borderRadius: "50%",
              background: "#fff3ec",
              boxShadow: "0 0 0 2px rgba(120, 23, 42, 0.12)",
            }}
          />
        </motion.div>
      </div>

      <header className="site-header sticky top-0 z-40 border-b px-5 sm:px-8">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between">
          <a href="#top" className="brand-lockup" aria-label="CipherDoc home">
            <span className="brand-mark">
              <ShieldCheck aria-hidden="true" className="size-[21px]" />
            </span>
            <span className="brand-name">
              CipherDoc <span>Translate</span>
            </span>
          </a>

          <nav aria-label="Main navigation" className="flex items-center gap-1">
            <a className="nav-link hidden sm:inline-flex" href="#how-it-works">
              How it works
            </a>
            <a className="nav-link hidden sm:inline-flex" href="#languages">
              Languages
            </a>
            <a className="nav-link hidden sm:inline-flex" href="#privacy">
              Privacy
            </a>
            <a className="button-primary ml-2" href="#tool">
              Open workspace <ArrowRight aria-hidden="true" className="size-4" />
            </a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero-section relative overflow-hidden px-5 sm:px-8">
          <div className="hero-inner mx-auto grid max-w-7xl items-center gap-10 py-14 sm:py-20 lg:min-h-[590px] lg:grid-cols-[0.88fr_1.12fr] lg:gap-8 lg:py-16">
            <motion.div style={{ y: heroY }} className="hero-copy relative z-10">
              <p className="eyebrow">
                <span className="eyebrow-dot" />
                Translate · Keep control · Move forward
              </p>
              <h1 className="editorial-heading hero-title mt-6">
                Translate with
                <br />
                <em>confidence.</em>
              </h1>
              <p className="hero-description mt-6 max-w-lg">
                Move a document into another language without handing over the
                original file. Thoughtful translation, with a clear view of
                what stays private and what gets shared.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a className="button-primary button-large" href="#tool">
                  Translate a document
                  <ArrowRight aria-hidden="true" className="size-4" />
                </a>
                <a className="button-secondary button-large" href="#how-it-works">
                  See how it works
                  <ArrowDown aria-hidden="true" className="size-4" />
                </a>
              </div>
              <p className="hero-note mt-5">
                <LockKeyhole aria-hidden="true" className="size-3.5" />
                Your original file stays in your browser
              </p>
            </motion.div>

            <div
              className="hero-art"
              role="img"
              aria-label="Illustration of a private document translation"
            >
              <div className="architecture architecture-back" />
              <div className="architecture architecture-front" />
              <div className="art-glow" />
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />

              <div className="file-float">
                <span className="file-badge">PDF</span>
                <span className="file-name">research-notes.pdf</span>
                <span className="file-size">Original stays here</span>
              </div>

              <div className="translate-card">
                <div className="translate-card-top">
                  <span className="translate-card-kicker">DOCUMENT LANGUAGE</span>
                  <span className="live-dot" />
                </div>
                <div className="language-row">
                  <span className="language-flag">EN</span>
                  <span>English</span>
                  <Check aria-hidden="true" className="size-4" />
                </div>
                <div className="language-row selected">
                  <span className="language-flag">FR</span>
                  <span>Français</span>
                  <ArrowRight aria-hidden="true" className="size-4" />
                </div>
                <div className="language-row muted">
                  <span className="language-flag">ES</span>
                  <span>Español</span>
                </div>
                <div className="translate-status">
                  <span className="status-check">
                    <Check aria-hidden="true" className="size-3.5" />
                  </span>
                  <span>
                    <strong>Ready to translate</strong>
                    <small>Text only · sent over HTTPS</small>
                  </span>
                </div>
              </div>

              <div className="page-float" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>

              <div className="art-caption">
                <span className="caption-line" />
                <span>Private by design. Clear by default.</span>
              </div>
            </div>
          </div>
        </section>

        <section className="proof-strip px-5 sm:px-8" aria-label="Product details">
          <div className="proof-inner mx-auto grid max-w-7xl gap-5 py-5 sm:grid-cols-3 sm:gap-0 sm:py-6">
            <div className="proof-item">
              <Globe2 aria-hidden="true" className="proof-icon" />
              <span>
                <strong>9 supported languages</strong>
                <small>From English to Japanese</small>
              </span>
            </div>
            <div className="proof-item">
              <FileText aria-hidden="true" className="proof-icon" />
              <span>
                <strong>PDF and plain text</strong>
                <small>Up to 25 MB per file</small>
              </span>
            </div>
            <div className="proof-item">
              <LockKeyhole aria-hidden="true" className="proof-icon" />
              <span>
                <strong>Encrypted local history</strong>
                <small>With an in-memory key</small>
              </span>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="section-pad px-5 sm:px-8">
          <div className="mx-auto max-w-7xl">
            <div className="section-heading grid gap-5 md:grid-cols-[0.8fr_1.2fr] md:items-end">
              <div>
                <p className="eyebrow">A considered workflow</p>
                <h2 className="editorial-heading section-title mt-3">
                  A simpler way through.
                </h2>
              </div>
              <p className="section-intro md:justify-self-end">
                From the first page to the final download, the steps are
                straightforward—and the privacy boundaries are visible at each
                one.
              </p>
            </div>

            <div className="workflow-grid mt-10 grid gap-4 md:grid-cols-3">
              {WORKFLOW.map((step) => {
                const Icon = step.icon;
                return (
                  <article className="workflow-card" key={step.number}>
                    <div className="workflow-card-top">
                      <span className="workflow-number">{step.number}</span>
                      <span className="workflow-icon">
                        <Icon aria-hidden="true" className="size-5" />
                      </span>
                    </div>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="languages" className="language-section px-5 sm:px-8">
          <div className="mx-auto grid max-w-7xl gap-8 py-12 md:grid-cols-[1fr_auto] md:items-center md:py-14">
            <div>
              <p className="eyebrow">Made for real documents</p>
              <h2 className="editorial-heading section-title mt-3">
                Your words, in another language.
              </h2>
              <p className="section-intro mt-3 max-w-2xl">
                Translate between any of the languages available in the
                workspace. Choose the source and destination before you begin.
              </p>
            </div>
            <div className="language-pills" aria-label="Supported languages">
              {LANGUAGE_NAMES.map((language) => (
                <span className="language-pill" key={language}>
                  {language}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section id="privacy" className="privacy-section section-pad px-5 sm:px-8">
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.82fr_1.18fr]">
            <div>
              <p className="eyebrow">No vague promises</p>
              <h2 className="editorial-heading section-title mt-3">
                Privacy, with the fine print included.
              </h2>
              <p className="section-intro mt-4">
                The original file is processed in your browser. The text you
                choose to translate is sent to this app&apos;s server route and
                forwarded to Google Gemini. Use a deployment you trust.
              </p>
              <a className="text-link mt-5" href="#tool">
                Start a translation
                <ArrowRight aria-hidden="true" className="size-4" />
              </a>
            </div>

            <div className="privacy-details">
              <article className="privacy-detail">
                <span className="privacy-check">
                  <Check aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h3>The original stays local</h3>
                  <p>
                    PDF parsing and page rendering happen in the browser. The
                    original PDF bytes are not uploaded.
                  </p>
                </div>
              </article>
              <article className="privacy-detail">
                <span className="privacy-check">
                  <Check aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h3>History is encrypted on this device</h3>
                  <p>
                    Translated output is encrypted with AES-256-GCM before it
                    is stored in IndexedDB. Filenames and language metadata
                    remain visible.
                  </p>
                </div>
              </article>
              <article className="privacy-detail">
                <span className="privacy-check">
                  <Check aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h3>Key destruction has a clear limit</h3>
                  <p>
                    Destroy Key releases the active in-memory key reference.
                    It does not forensically wipe browser memory or remove the
                    encrypted records.
                  </p>
                </div>
              </article>
              <p className="privacy-footnote">
                Translated PDFs are visual reconstructions, not certified
                redactions. Layout and searchable text may differ from the
                original.
              </p>
            </div>
          </div>
        </section>

        <section id="tool" className="workspace-section px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-7xl">
            <div className="workspace-heading mb-8 flex flex-wrap items-end justify-between gap-5">
              <div>
                <p className="eyebrow">Your document, your call</p>
                <h2 className="editorial-heading section-title mt-3">
                  The translation desk.
                </h2>
              </div>
              <p className="workspace-intro">
                Start with a file or a few lines of text.
                <br />
                Nothing moves until you choose to translate.
              </p>
            </div>
            <Tool />
          </div>
        </section>
      </main>

      <footer className="site-footer px-5 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 py-7 sm:flex-row sm:items-center sm:justify-between">
          <a href="#top" className="brand-lockup" aria-label="CipherDoc home">
            <span className="brand-mark footer-mark">
              <ShieldCheck aria-hidden="true" className="size-[18px]" />
            </span>
            <span className="brand-name">
              CipherDoc <span>Translate</span>
            </span>
          </a>
          <p>
            Local document processing. Encrypted browser history. Honest
            boundaries.
          </p>
          <nav aria-label="Footer navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#privacy">Privacy</a>
            <a href="#tool">Workspace</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
