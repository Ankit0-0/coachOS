import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { getAiProvider } from "../src/features/ai/index.js";
import { createOpenAiCompatibleProvider } from "../src/features/ai/openai-compatible.js";

const replySchema = z.object({ items: z.array(z.object({ food: z.string(), grams: z.number() })) });
const validate = (value: unknown) => replySchema.parse(value);

const request = {
  system: "Extract foods.",
  user: "100 g paneer",
  schema: { type: "object" },
};

function provider(overrides: { timeoutMs?: number; visionModel?: string } = {}) {
  return createOpenAiCompatibleProvider({
    name: "test",
    baseUrl: "https://ai.example.test/v1/",
    apiKey: "test-key",
    textModel: "text-model",
    visionModel: overrides.visionModel,
    timeoutMs: overrides.timeoutMs ?? 2_000,
    retryDelayMs: 1,
  });
}

function completion(content: string, finishReason = "stop") {
  return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OpenAI-compatible AI provider", () => {
  it("parses a valid reply", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      completion('{"items":[{"food":"paneer","grams":100}]}'),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await provider().complete(request, validate);

    expect(result).toEqual({ status: "ok", data: { items: [{ food: "paneer", grams: 100 }] } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? ["", {}];
    expect(url).toBe("https://ai.example.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("text-model");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.messages[1].content).toBe("100 g paneer");
  });

  it("accepts JSON wrapped in a code fence", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => completion('```json\n{"items":[]}\n```')));
    expect(await provider().complete(request, validate)).toEqual({ status: "ok", data: { items: [] } });
  });

  it("retries a malformed reply once, then answers unusable", async () => {
    const fetchMock = vi.fn(async () => completion('{"items":"not a list"}'));
    vi.stubGlobal("fetch", fetchMock);

    const result = await provider().complete(request, validate);

    expect(result.status).toBe("unusable");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses the retry when the second reply is good", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(completion("not json"))
      .mockResolvedValueOnce(completion('{"items":[]}'));
    vi.stubGlobal("fetch", fetchMock);

    expect(await provider().complete(request, validate)).toEqual({ status: "ok", data: { items: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a truncated reply as unusable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => completion('{"items":[', "length")));
    expect((await provider().complete(request, validate)).status).toBe("unusable");
  });

  it("retries a 5xx once, then answers unavailable", async () => {
    const fetchMock = vi.fn(async () => new Response("upstream down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await provider().complete(request, validate)).toEqual({ status: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 4xx", async () => {
    const fetchMock = vi.fn(async () => new Response("bad key", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await provider().complete(request, validate)).toEqual({ status: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("answers unavailable when the provider times out", async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await provider({ timeoutMs: 30 }).complete(request, validate);

    expect(result).toEqual({ status: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets one request set its own deadline", async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const started = Date.now();
    const result = await provider({ timeoutMs: 60_000 }).complete({ ...request, timeoutMs: 30 }, validate);

    expect(result).toEqual({ status: "unavailable" });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("sends images to the vision model as data URLs", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => completion('{"items":[]}'));
    vi.stubGlobal("fetch", fetchMock);

    await provider({ visionModel: "vision-model" }).complete(
      { ...request, images: [{ contentType: "image/jpeg", base64: "AAAA" }] },
      validate,
    );

    const [, init] = fetchMock.mock.calls[0] ?? ["", {}];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("vision-model");
    expect(body.messages[1].content[1]).toEqual({ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } });
  });

  it("answers unavailable for images when no vision model is set, without a call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await provider().complete(
      { ...request, images: [{ contentType: "image/jpeg", base64: "AAAA" }] },
      validate,
    );

    expect(result).toEqual({ status: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("with no key configured, answers unavailable without a network call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const configured = getAiProvider();

    expect(configured.name).toBe("none");
    expect(await configured.complete(request, validate)).toEqual({ status: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
