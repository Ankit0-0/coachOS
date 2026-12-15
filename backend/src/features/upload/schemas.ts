import { z } from "zod";

/**
 * Allowlisted types, mapped to the extension the generated key gets. Anything
 * not listed here is rejected. The bucket holds images, plus the documents a
 * coach imports a plan from; which purpose may upload which type is
 * `PURPOSE_CONTENT_TYPES` below, so a document can never land where the apps
 * render an image.
 */
export const ALLOWED_CONTENT_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
} as const;

export type AllowedContentType = keyof typeof ALLOWED_CONTENT_TYPES;

export const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const satisfies readonly AllowedContentType[];

/**
 * Where the file is going, which decides the folder inside the user's prefix.
 * "exercise" and "diet-item" are library images an admin uploads;
 * "plan-import" is a coach's own plan, read once and then deleted.
 */
export const UPLOAD_PURPOSES = ["weight", "diet", "avatar", "exercise", "diet-item", "plan-import"] as const;

export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/** Images everywhere; documents only for an import. */
export const PURPOSE_CONTENT_TYPES: Record<UploadPurpose, readonly AllowedContentType[]> = {
  weight: IMAGE_CONTENT_TYPES,
  diet: IMAGE_CONTENT_TYPES,
  avatar: IMAGE_CONTENT_TYPES,
  exercise: IMAGE_CONTENT_TYPES,
  "diet-item": IMAGE_CONTENT_TYPES,
  "plan-import": [
    ...IMAGE_CONTENT_TYPES,
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
  ],
};

/**
 * Note what is deliberately absent: there is no `key` or `path` field. Zod
 * strips unknown keys, so a client sending one is ignored outright — the key is
 * always generated server-side under the caller's own id. Accepting a path
 * fragment from the client would let one user overwrite another user's image.
 */
export const presignSchema = z
  .object({
    contentType: z.enum(Object.keys(ALLOWED_CONTENT_TYPES) as [AllowedContentType, ...AllowedContentType[]]),
    purpose: z.enum(UPLOAD_PURPOSES),
  })
  .refine((input) => PURPOSE_CONTENT_TYPES[input.purpose].includes(input.contentType), {
    message: "contentType is not allowed for this purpose",
    path: ["contentType"],
  });
