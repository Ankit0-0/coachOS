import { z } from "zod";

export const aiConsentSchema = z.object({
  granted: z.boolean(),
});
