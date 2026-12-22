# CipherDoc Translate

Translate PDF and plain-text documents in a browser-based workspace, with a
clear boundary between local document processing and the text sent for
translation.

## What it does

- Accepts PDF and TXT files up to **25 MB**, or text pasted into the workspace.
- Supports English, Spanish, French, German, Hindi, Telugu, Kannada, Russian,
  and Japanese.
- Parses PDFs, renders their pages, and reconstructs translated PDFs in the
  browser. The original PDF file is not uploaded.
- Sends extracted or pasted text to the app's server route, which forwards it
  to Google Gemini. The Gemini API key stays on the server.
- Lets you preview, copy, and download the result. Translated output can also
  be saved in this browser's encrypted history.

Scanned PDFs without selectable text are not supported; OCR is not included.

## Quick start

### Requirements

- Node.js **20.9.0 or newer**
- npm
- A Google Gemini API key for translation

### 1. Install dependencies

From the project root:

```bash
npm ci
```

### 2. Configure Gemini

Create a file named `.env.local` in the project root, alongside `package.json`:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Replace `your_gemini_api_key` with a key from
[Google AI Studio](https://aistudio.google.com/). `GEMINI_MODEL` is optional;
if omitted, the app uses `gemini-3.5-flash-lite`.

Keep the key server-only:

- Do not add a `NEXT_PUBLIC_` prefix.
- Do not commit `.env.local`. It is excluded by `.gitignore`.
- On Windows, turn on **File name extensions** in File Explorer and confirm the
  file is `.env.local`, not `.env.local.txt`.
- Restart the development server after changing environment variables.

### 3. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Check that the server sees the key at
[http://localhost:3000/api/translate](http://localhost:3000/api/translate).
A configured local server responds with JSON containing `"configured": true`.
This status endpoint does not return the key itself.

## Using the workspace

1. Select **Upload File** for a PDF/TXT file, or **Paste Text** to enter text.
2. Choose different source and target languages.
3. Select **Translate** and follow the progress steps.
4. Review the side-by-side text preview, then copy or download the result.
5. Use **Try Sample** to explore the workflow without preparing a document.

Uploads are limited to **25 MB**. Translation requests are sent in batches of
up to 20 text blocks and 15,000 characters per request.

## How processing works

### PDFs

`pdfjs-dist` extracts selectable text and its page positions in the browser.
The app sends text segments—not the original PDF—to `/api/translate`. It then
renders the original pages locally and overlays the translated text to create
a new PDF.

This visual reconstruction can change layout and does not preserve the
original's searchable/vector text. It is not a certified PDF redaction
workflow.

### Plain text

TXT files are read in the browser. The text is sent to the same translation
route, and the translated result can be copied or downloaded as a text file.

### Translation service

The browser posts text, source language, and target language to
`/api/translate`. The server route validates the request and forwards it to
Google Gemini using the server-side `GEMINI_API_KEY`. In production, serve the
app over HTTPS; the original uploaded file is not sent to Gemini.

## Privacy and security boundaries

CipherDoc is designed to keep original files local, but translation requires
sharing the text you want translated. Review these boundaries before using a
hosted instance.

### Stays in your browser

- Original PDF bytes and TXT files are read and processed by the browser.
- Translated output is encrypted before it is saved to this browser's
  IndexedDB history.
- The AES-256-GCM key is non-extractable and held only in memory. It is not
  saved alongside the encrypted history.

### Leaves your browser or remains visible

- Extracted PDF text or pasted/TXT contents are sent to the app's
  `/api/translate` route and forwarded to Google Gemini.
- The operator of a hosted instance can process translation requests. Only use
  a deployment you trust, and review Google's data policies.
- History metadata—including filenames, language codes, timestamps, record
  IDs, and IVs—is not encrypted.
- Downloaded translations are ordinary files on disk and are not encrypted by
  the app.
- Browser extensions, malware, and other software running in the browser are
  outside the app's protection boundary.

### Destroying the history key

**Destroy Key** releases the active in-memory key reference. Refreshing or
closing the tab also loses that reference. Afterward, this app cannot decrypt
the saved history, but the action does not forensically erase browser memory or
delete the encrypted IndexedDB records. Clear the history separately if you
want to remove those records.

The downloadable erasure receipt is unsigned, client-generated evidence of the
app action—not proof of physical memory zeroization or storage erasure.

## Deployment

### Vercel

1. Import the project into Vercel with the repository root as the project root.
2. In **Project Settings → Environment Variables**, set `GEMINI_API_KEY` for
   each environment where translation should work. Optionally set
   `GEMINI_MODEL`.
3. Deploy or redeploy after changing environment variables.
4. Check `https://your-deployment.example/api/translate` and confirm
   `"configured": true`, then test a short translation.

Never use a `NEXT_PUBLIC_` prefix for the API key. Keep it in the server
environment only.

### Public access warning

The translation endpoint does not currently provide login or durable rate
limiting. Anyone who can reach a public deployment may use its configured
Gemini quota. Use deployment protection for private instances. Before offering
an unrestricted public service, add authentication and durable rate limiting.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run lint` | Run ESLint |
| `npm run build` | Create a production build |
| `npm run start` | Serve a production build |

For production, run `npm run build` before `npm run start`.

## Project layout

```text
src/
  app/
    api/translate/route.ts  Gemini proxy and request validation
    globals.css             Site and workspace styling
    layout.tsx              Root layout and metadata
    page.tsx                Landing page and translation workspace
  components/
    Tool.tsx                Upload, translation, preview, and history UI
  lib/
    crypto.ts               Browser AES-GCM helpers
    history.ts              Encrypted IndexedDB history
    pdf.ts                  Local PDF parsing and reconstruction
    translate.ts            Supported languages and browser API client
```

## Troubleshooting

- **“Gemini key not configured”**: Check that `.env.local` is in the project
  root, its filename does not end in `.txt`, and it contains a non-empty
  `GEMINI_API_KEY`. Restart the dev server after editing it.
- **Translation route offline**: Confirm `npm run dev` is running, or check the
  health endpoint on the deployment.
- **Gemini quota or request errors**: Check the configured key, model access,
  and account quota. The app displays service errors in the workspace.
- **PDF has no selectable text**: Scanned documents need OCR, which this
  project does not currently provide.
- **History cannot be decrypted after refresh**: The encryption key is
  intentionally ephemeral and is not persisted.
