/** Groq's OpenAI-compatible chat API. Returns null when no key is set or the call fails. */
export function groqConfigured() {
  return Boolean(process.env.GROQ_API_KEY);
}

type Msg = { role: "system" | "user"; content: string };

export async function groqChat(messages: Msg[], opts: { temperature?: number; maxTokens?: number; json?: boolean; timeoutMs?: number; model?: string } = {}) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const model = opts.model || process.env.GROQ_MODEL || "openai/gpt-oss-120b";
  const base: Record<string, unknown> = {
    model,
    temperature: opts.temperature ?? 0.4,
    max_completion_tokens: opts.maxTokens ?? 600,
    messages,
  };
  if (opts.json) base.response_format = { type: "json_object" };
  const isGptOss = model.startsWith("openai/gpt-oss");
  for (const extra of isGptOss ? [{ reasoning_effort: "low", include_reasoning: false }, {}] : [{}]) {
    try {
      const r = await fetch(process.env.GROQ_API_URL || "https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...base, ...extra }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      });
      if (r.status === 400 && Object.keys(extra).length) continue; // model does not take these options
      if (!r.ok) return null;
      const j = await r.json();
      const text = String(j.choices?.[0]?.message?.content ?? "").trim();
      return text || null;
    } catch {
      return null;
    }
  }
  return null;
}
