import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

const PROMPT_ENHANCE_MAX_CHARS = 50_000;

const PromptProjectFileExcerpt = Schema.Struct({
  path: TrimmedNonEmptyString,
  content: Schema.String.check(Schema.isMaxLength(8_000)),
});

export const PromptProjectContext = Schema.Struct({
  fileTree: Schema.Array(TrimmedNonEmptyString),
  matchedFiles: Schema.Array(TrimmedNonEmptyString),
  excerpts: Schema.Array(PromptProjectFileExcerpt),
});
export type PromptProjectContext = typeof PromptProjectContext.Type;

export const PromptEnhanceInput = Schema.Struct({
  prompt: TrimmedNonEmptyString.check(Schema.isMaxLength(PROMPT_ENHANCE_MAX_CHARS)),
  cwd: Schema.optional(TrimmedNonEmptyString),
  projectId: Schema.optional(ProjectId),
  modelSelection: Schema.optional(ModelSelection),
  projectContext: Schema.optional(PromptProjectContext),
});
export type PromptEnhanceInput = typeof PromptEnhanceInput.Type;

export const PromptEnhanceResult = Schema.Struct({
  enhancedPrompt: TrimmedNonEmptyString,
});
export type PromptEnhanceResult = typeof PromptEnhanceResult.Type;

export class PromptEnhanceError extends Schema.TaggedError<PromptEnhanceError>()(
  "PromptEnhanceError",
  {
    detail: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail && this.detail.trim().length > 0 ? this.detail : "Failed to enhance prompt.";
  }
}
