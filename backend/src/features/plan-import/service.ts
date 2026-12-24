import { getLogger } from "../../config/logger.js";
import { assertAiConsent } from "../../utils/ai-consent.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";
import { getAiProvider } from "../ai/index.js";
import { deleteObject, getObjectBytes, isOwnedKey } from "../upload/service.js";
import { draftHasContent, normalizeDraft, type PlanDraft } from "./draft.js";
import { extractDocument } from "./extract.js";
import { DRAFT_JSON_SCHEMA, draftReplySchema } from "./schemas.js";

/** The most a plan file may be. Presigned PUTs don't cap size, so it is checked on the way back. */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
/** A whole plan is a longer answer than a meal, and a scan takes a while to read. */
const IMPORT_TIMEOUT_MS = 60_000;
const IMPORT_MAX_OUTPUT_TOKENS = 8192;

function systemPrompt(type: PlanDraft["type"]): string {
  const kind = type === "WORKOUT" ? "workout" : "diet";
  return [
    `You copy a fitness coach's own ${kind} plan from a document into a form.`,
    "Copy only what is written. Never invent an exercise, a meal, a weight, a rep or set count, or a calorie figure.",
    'When the document doesn\'t say something, leave that field empty ("").',
    "The plan repeats over a cycle of 1 to 31 days. Give one entry per day of the cycle, in order. A plan written as a week is a 7-day cycle.",
    "Mark a day a rest day only when the document says so.",
    type === "WORKOUT"
      ? "Put each day's exercises on it, with sets, reps and rest as written (\"8-10\", \"90s\"). Leave meals empty."
      : 'Put each day\'s meals on it, one entry per meal, with its foods and amounts as written ("Breakfast: 2 eggs, 1 toast"). Leave exercises empty.',
    "Put anything you were unsure of or could not read in warnings, in plain words for the coach.",
  ].join("\n");
}

/** Best effort: a file left behind is cleaned up with the account, never a reason to fail. */
async function deleteQuietly(key: string): Promise<void> {
  try {
    await deleteObject(key);
  } catch (error) {
    getLogger().warn({ err: error, key }, "importPlan: could not delete the uploaded file");
  }
}

async function readUpload(key: string): Promise<{ contentType: string; bytes: Buffer }> {
  try {
    return await getObjectBytes(key, MAX_IMPORT_BYTES);
  } catch (error) {
    if (error instanceof Error && error.message === "OBJECT_TOO_LARGE") {
      await deleteQuietly(key);
      throw new Error("FILE_TOO_LARGE");
    }
    if (error instanceof Error && error.name === "NoSuchKey") throw new Error("FILE_NOT_FOUND");
    throw error;
  }
}

/**
 * A coach's plan file as a draft for the plan builder. Writes nothing: the
 * file is read once and deleted, and the draft is saved, if at all, through
 * the builder's normal save once the coach has checked it.
 */
export async function importPlan(coachId: string, input: { key: string; type: PlanDraft["type"] }): Promise<PlanDraft> {
  await assertCoachApproved(coachId);
  await assertAiConsent(coachId);
  if (!isOwnedKey(input.key, coachId) || !input.key.startsWith(`users/${coachId}/plan-import/`)) {
    throw new Error("FORBIDDEN_KEY");
  }

  const file = await readUpload(input.key);
  await deleteQuietly(input.key);

  const document = await extractDocument(file.contentType, file.bytes);
  if (document.kind === "text" && !document.text.trim()) throw new Error("EXTRACTION_EMPTY");

  const provider = getAiProvider();
  if (document.kind === "images" && !provider.supportsImages) throw new Error("AI_UNAVAILABLE");

  const result = await provider.complete(
    {
      system: systemPrompt(input.type),
      user:
        document.kind === "text"
          ? `The document's text:\n\n${document.text}`
          : "The document is in the images, in page order.",
      schema: DRAFT_JSON_SCHEMA,
      ...(document.kind === "images" ? { images: document.images } : {}),
      maxOutputTokens: IMPORT_MAX_OUTPUT_TOKENS,
      timeoutMs: IMPORT_TIMEOUT_MS,
    },
    (value) => draftReplySchema.parse(value),
  );
  if (result.status === "unavailable") throw new Error("AI_UNAVAILABLE");
  if (result.status === "unusable") throw new Error("EXTRACTION_EMPTY");

  const draft = normalizeDraft(result.data, input.type);
  if (!draftHasContent(draft)) throw new Error("EXTRACTION_EMPTY");

  getLogger().info(
    { coachId, type: input.type, source: document.kind, days: draft.cycleLengthDays },
    "importPlan: drafted a plan from a file",
  );
  return draft;
}
