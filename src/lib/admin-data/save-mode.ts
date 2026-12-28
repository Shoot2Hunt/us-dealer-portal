/**
 * What a save does with content that can have a draft (Sanity documents):
 *  - publish: dealers see it, and any draft is gone (the default, and all there is for Postgres)
 *  - draft: keep it for later; what dealers see doesn't change
 *  - unpublish: take the page away from dealers and keep it as a draft
 *  - discard: throw the draft away and go back to what dealers see
 */
export const SAVE_MODES = ["publish", "draft", "unpublish", "discard"] as const;
export type SaveMode = (typeof SAVE_MODES)[number];
