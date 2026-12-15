import { env, type AiProviderName } from "../../config/env.js";
import { createOpenAiCompatibleProvider } from "./openai-compatible.js";
import { nullAiProvider, type AiProvider } from "./provider.js";

export type { AiProvider, AiResult, AiTextRequest } from "./provider.js";
export { nullAiProvider } from "./provider.js";

/** Each provider's OpenAI-compatible endpoint, unless AI_PROVIDER_BASE_URL overrides it. */
const DEFAULT_BASE_URLS: Record<Exclude<AiProviderName, "none">, string> = {
  huggingface: "https://router.huggingface.co/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
};

let override: AiProvider | null = null;

/** The configured provider, or one that answers "unavailable" when there is none. */
export function getAiProvider(): AiProvider {
  if (override) return override;
  const name = env.aiProvider;
  if (name === "none" || !env.aiProviderApiKey || !env.aiTextModel) return nullAiProvider;
  return createOpenAiCompatibleProvider({
    name,
    baseUrl: env.aiProviderBaseUrl ?? DEFAULT_BASE_URLS[name],
    apiKey: env.aiProviderApiKey,
    textModel: env.aiTextModel,
    visionModel: env.aiVisionModel,
  });
}

/** Tests stub the provider here; pass null to restore the configured one. */
export function setAiProviderForTesting(provider: AiProvider | null): void {
  override = provider;
}
