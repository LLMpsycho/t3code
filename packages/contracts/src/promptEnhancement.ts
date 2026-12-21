import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

const PROMPT_ENHANCE_MAX_CHARS = 50_000;

export const PromptEnhanceInput = Schema.Struct({
  prompt: TrimmedNonEmptyString.check(Schema.isMaxLength(PROMPT_ENHANCE_MAX_CHARS)),
  cwd: Schema.optional(TrimmedNonEmptyString),
  projectId: Schema.optional(ProjectId),
  modelSelection: Schema.optional(ModelSelection),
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
