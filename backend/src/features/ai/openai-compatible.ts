import { getLogger } from "../../config/logger.js";
import type { AiProvider, AiResult, AiTextRequest } from "./provider.js";

/**
 * An adapter for any OpenAI-compatible `/chat/completions` endpoint with
 * `response_format: json_schema`: the Hugging Face router and Gemini's
 * OpenAI endpoint both are. Logs model, status and latency only, never a
 * prompt or a reply: those hold clients' meal photos and coaches' plans.
 */

export type OpenAiCompatibleConfig = {
  name: string;
  baseUrl: string;
  apiKey: string;
  textModel: string;
  /** Without one, requests with images answer "unavailable". */
  visionModel: string | undefined;
  timeoutMs?: number;
  retryDelayMs?: number;
};

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_RETRY_DELAY_MS = 400;
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

/** One attempt's outcome: the data, or why it failed and whether a second try is worth making. */
type Attempt<T> = { ok: true; data: T } | { ok: false; retry: boolean; result: AiResult<never> };

class InvalidReply extends Error {}

function stripCodeFence(text: string): string {
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(text);
  return fenced?.[1] ?? text;
}

function replyText(body: unknown): string {
  const choice = (body as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null)
    ?.choices?.[0];
  if (choice?.finish_reason === "length") throw new InvalidReply("truncated");
  const content = choice?.message?.content;
  if (typeof content !== "string" || content.trim() === "") throw new InvalidReply("empty");
  return content;
}

export function createOpenAiCompatibleProvider(config: OpenAiCompatibleConfig): AiProvider {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelayMs = config.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const endpoint = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  async function attempt<T>(
    model: string,
    body: string,
    signal: AbortSignal,
    validate: (value: unknown) => T,
  ): Promise<Attempt<T>> {
    const started = Date.now();
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
        body,
        signal,
      });
    } catch (error) {
      const timedOut = signal.aborted;
      getLogger().warn(
        { provider: config.name, model, latencyMs: Date.now() - started, timedOut, errorName: (error as Error).name },
        "ai: provider request failed",
      );
      return { ok: false, retry: false, result: { status: "unavailable" } };
    }

    const latencyMs = Date.now() - started;
    if (!response.ok) {
      // Drain without reading it into a log.
      await response.body?.cancel().catch(() => undefined);
      getLogger().warn({ provider: config.name, model, status: response.status, latencyMs }, "ai: provider answered an error");
      return { ok: false, retry: response.status >= 500, result: { status: "unavailable" } };
    }

    try {
      const value: unknown = JSON.parse(stripCodeFence(replyText(await response.json())));
      const data = validate(value);
      getLogger().debug({ provider: config.name, model, latencyMs }, "ai: reply accepted");
      return { ok: true, data };
    } catch (error) {
      if (signal.aborted) {
        getLogger().warn({ provider: config.name, model, latencyMs, timedOut: true }, "ai: provider request failed");
        return { ok: false, retry: false, result: { status: "unavailable" } };
      }
      const reason = error instanceof InvalidReply ? error.message : "invalid_shape";
      getLogger().debug({ provider: config.name, model, latencyMs, reason }, "ai: reply not in the shape asked for");
      return { ok: false, retry: true, result: { status: "unusable", reason } };
    }
  }

  return {
    name: config.name,
    supportsImages: Boolean(config.visionModel),

    async complete<T>(request: AiTextRequest, validate: (value: unknown) => T): Promise<AiResult<T>> {
      const hasImages = (request.images?.length ?? 0) > 0;
      const model = hasImages ? config.visionModel : config.textModel;
      if (!model) {
        getLogger().debug({ provider: config.name, hasImages }, "ai: no model configured for this request");
        return { status: "unavailable" };
      }

      const userContent = hasImages
        ? [
            { type: "text", text: request.user },
            ...(request.images ?? []).map((image) => ({
              type: "image_url",
              image_url: { url: `data:${image.contentType};base64,${image.base64}` },
            })),
          ]
        : request.user;

      const body = JSON.stringify({
        model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: userContent },
        ],
        response_format: { type: "json_schema", json_schema: { name: "reply", strict: true, schema: request.schema } },
        max_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      });

      // One deadline for the whole call, retry included.
      const signal = AbortSignal.timeout(request.timeoutMs ?? timeoutMs);
      const first = await attempt(model, body, signal, validate);
      if (first.ok) return { status: "ok", data: first.data };
      if (!first.retry || signal.aborted) return first.result;

      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      if (signal.aborted) return { status: "unavailable" };
      const second = await attempt(model, body, signal, validate);
      return second.ok ? { status: "ok", data: second.data } : second.result;
    },
  };
}
