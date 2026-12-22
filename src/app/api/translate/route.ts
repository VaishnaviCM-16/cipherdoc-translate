import { LANGUAGE_LABELS, type SupportedLanguageCode } from "@/lib/translate";

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

interface TranslationRequest {
  texts?: unknown;
  source?: unknown;
  target?: unknown;
}

const MAX_BATCH_SIZE = 20;
const MAX_BATCH_CHARACTERS = 15_000;
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

function getApiKey() {
  return process.env.GEMINI_API_KEY?.trim();
}

function getModel() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

function isLanguageCode(value: unknown): value is SupportedLanguageCode {
  return typeof value === "string" && Object.hasOwn(LANGUAGE_LABELS, value);
}

function isTranslationRequest(value: unknown): value is TranslationRequest {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => typeof item === "string" && item.trim().length > 0
    )
  );
}

export async function GET() {
  return Response.json(
    {
      status: "ok",
      configured: Boolean(getApiKey()),
      model: getModel(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  if (!isTranslationRequest(payload)) {
    return Response.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  const { texts, source, target } = payload;
  if (
    !isNonEmptyStringArray(texts) ||
    texts.length === 0 ||
    texts.length > MAX_BATCH_SIZE
  ) {
    return Response.json(
      { error: `Provide between 1 and ${MAX_BATCH_SIZE} non-empty text blocks.` },
      { status: 400 }
    );
  }
  const inputTexts = texts;
  const batchLength = inputTexts.reduce((total, text) => total + text.length, 0);
  if (batchLength > MAX_BATCH_CHARACTERS) {
    return Response.json(
      {
        error: `Text blocks must total ${MAX_BATCH_CHARACTERS.toLocaleString()} characters or fewer per request.`,
      },
      { status: 413 }
    );
  }
  if (!isLanguageCode(source) || !isLanguageCode(target) || source === target) {
    return Response.json(
      { error: "Choose two different supported languages." },
      { status: 400 }
    );
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return Response.json(
      {
        error:
          "Gemini is not configured. Add GEMINI_API_KEY to .env.local and restart the server.",
      },
      { status: 503 }
    );
  }

  const configuredModel = getModel();
  if (!/^[a-zA-Z0-9._-]+$/.test(configuredModel)) {
    return Response.json(
      { error: "GEMINI_MODEL contains unsupported characters." },
      { status: 500 }
    );
  }
  const model = configuredModel;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      cache: "no-store",
      signal: request.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Translate each string in this JSON array from ${LANGUAGE_LABELS[source]} to ${LANGUAGE_LABELS[target]}. Preserve meaning, names, numbers, punctuation, and formatting. Return exactly one translated string per input string in the same order.\n\n${JSON.stringify(inputTexts)}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 16384,
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
      }),
    });
  } catch {
    return Response.json(
      {
        error:
          "Could not reach Google Gemini. Check the server's network connection.",
      },
      { status: 502 }
    );
  }

  let result: GeminiResponse;
  try {
    result = (await response.json()) as GeminiResponse;
  } catch {
    return Response.json(
      { error: `Google Gemini returned an invalid response (HTTP ${response.status}).` },
      { status: 502 }
    );
  }

  if (!response.ok || result.error) {
    const status = response.status === 429 ? 429 : 502;
    return Response.json(
      {
        error:
          result.error?.message ??
          `Google Gemini request failed (HTTP ${response.status}).`,
      },
      { status }
    );
  }

  const generatedText = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!generatedText) {
    return Response.json(
      {
        error:
          "Google Gemini returned an empty translation. The request may have been blocked.",
      },
      { status: 502 }
    );
  }

  let translations: unknown;
  try {
    translations = JSON.parse(generatedText);
  } catch {
    return Response.json(
      { error: "Google Gemini returned invalid structured translation data." },
      { status: 502 }
    );
  }
  if (
    !isNonEmptyStringArray(translations) ||
    translations.length !== inputTexts.length
  ) {
    return Response.json(
      { error: "Google Gemini returned an incomplete translation batch." },
      { status: 502 }
    );
  }

  return Response.json({
    translations: translations.map((translation) => translation.trim()),
  });
}
