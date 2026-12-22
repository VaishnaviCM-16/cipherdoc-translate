export type SupportedLanguageCode =
  | "en"
  | "es"
  | "fr"
  | "de"
  | "hi"
  | "te"
  | "kn"
  | "ru"
  | "ja";

export const LANGUAGE_LABELS: Record<SupportedLanguageCode, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  hi: "Hindi",
  te: "Telugu",
  kn: "Kannada",
  ru: "Russian",
  ja: "Japanese",
};

interface TranslationResponse {
  translations?: unknown;
  error?: string;
}

/**
 * Sends extracted text to the app's server route, which keeps the Gemini API
 * key out of the browser bundle.
 */
export async function translateTexts(
  texts: string[],
  source: string,
  target: string
): Promise<string[]> {
  if (texts.length === 0 || source === target) return texts;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 90_000);
  let response: Response;
  try {
    response = await fetch("/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({ texts, source, target }),
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        "Translation timed out after 90 seconds. Try a shorter document or check the Gemini service."
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not connect to CipherDoc's /api/translate route. Confirm the Next.js server is running at this address. Details: ${reason}`
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  let data: TranslationResponse;
  try {
    data = (await response.json()) as TranslationResponse;
  } catch {
    throw new Error(
      `Translation service returned an invalid response (HTTP ${response.status}).`
    );
  }

  if (!response.ok) {
    throw new Error(
      data.error ??
        `Translation failed (HTTP ${response.status}). Check the server's GEMINI_API_KEY configuration.`
    );
  }

  if (
    !Array.isArray(data.translations) ||
    data.translations.length !== texts.length ||
    !data.translations.every(
      (translation): translation is string =>
        typeof translation === "string" && translation.trim().length > 0
    )
  ) {
    throw new Error(
      "Translation service returned an incomplete or invalid batch."
    );
  }

  return data.translations.map((translation) => translation.trim());
}

export async function translateText(
  text: string,
  source: string,
  target: string
): Promise<string> {
  const [translation] = await translateTexts([text], source, target);
  return translation ?? text;
}
