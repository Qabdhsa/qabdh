import "server-only";

type GeminiResult =
  | { ok: true; text: string }
  | { ok: false; error: "not_configured" | "unavailable" };

export async function generateGeminiText(
  prompt: string,
  options: { json?: boolean; maxOutputTokens?: number; temperature?: number } = {},
): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { ok: false, error: "not_configured" };

  for (const model of ["gemini-2.5-flash", "gemini-2.0-flash"] as const) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: options.temperature ?? 0.2,
              maxOutputTokens: options.maxOutputTokens ?? 700,
              ...(options.json ? { responseMimeType: "application/json" } : {}),
              ...(model === "gemini-2.5-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        console.error("Gemini request failed", { model, status: response.status });
        continue;
      }
      const payload = await response.json() as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return { ok: true, text };
      console.error("Gemini returned an empty candidate", { model });
    } catch (error) {
      console.error("Gemini request could not be completed", {
        model,
        message: error instanceof Error ? error.message : "unknown_error",
      });
    }
  }
  return { ok: false, error: "unavailable" };
}
