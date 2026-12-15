/**
 * The one seam between features and a model service. Every call is optional:
 * a feature that gets anything but "ok" falls back to manual entry.
 */

export type AiTextRequest = {
  system: string;
  user: string;
  /** JSON Schema the reply must match. */
  schema: object;
  /** Images as data the model can see, for a request that has any. */
  images?: { contentType: string; base64: string }[];
  maxOutputTokens?: number;
  /** The whole call's deadline, retry included, when it needs longer than the provider's default. */
  timeoutMs?: number;
};

export type AiResult<T> =
  | { status: "ok"; data: T }
  | { status: "unavailable" } // not configured, or the provider is down
  | { status: "unusable"; reason: string }; // answered, but not in the shape asked for

export interface AiProvider {
  readonly name: string;
  readonly supportsImages: boolean;
  /** `validate` throws when the reply doesn't fit; the provider retries once, then answers "unusable". */
  complete<T>(request: AiTextRequest, validate: (value: unknown) => T): Promise<AiResult<T>>;
}

/** Answers "unavailable" to everything, without a network call. */
export const nullAiProvider: AiProvider = {
  name: "none",
  supportsImages: false,
  complete: async () => ({ status: "unavailable" }),
};
