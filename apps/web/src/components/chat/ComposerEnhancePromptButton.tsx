import { useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { Wand2Icon } from "lucide-react";

import {
  readComposerDraftPrompt,
  useComposerThreadDraft,
  type ComposerThreadTarget,
} from "~/composerDraftStore";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";

function isUnsupportedPromptEnhanceError(error: unknown, message: string | null): boolean {
  if (message?.includes("Unknown request tag")) return true;
  if (error instanceof Error) {
    if (error.message.includes("Unknown request tag")) return true;
    if (
      "cause" in error &&
      error.cause instanceof Error &&
      error.cause.message.includes("Unknown request tag")
    ) {
      return true;
    }
  }
  return String(error ?? "").includes("Unknown request tag");
}

export function ComposerEnhancePromptButton({
  environmentId,
  draftTarget,
  cwd,
  projectId,
  disabled,
  onReplacePrompt,
}: {
  readonly environmentId: EnvironmentId;
  readonly draftTarget: ComposerThreadTarget;
  readonly cwd: string | null;
  readonly projectId: ProjectId | null;
  readonly disabled: boolean;
  readonly onReplacePrompt: (nextPrompt: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const draft = useComposerThreadDraft(draftTarget);
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const enhancePrompt = useAtomCommand(projectEnvironment.enhancePrompt, {
    reportFailure: false,
  });
  const collectPromptContext = useAtomCommand(projectEnvironment.collectPromptContext, {
    reportFailure: false,
  });

  const hasPromptText = draft.prompt.trim().length > 0;
  const isButtonDisabled = disabled || isEnhancing || !hasPromptText;
  const label = isEnhancing
    ? gt`Enhancing prompt...`
    : !hasPromptText
      ? gt`Type a prompt to enhance`
      : gt`Enhance prompt using project files`;

  const handleEnhance = () => {
    if (isButtonDisabled) return;
    const originalPrompt = draft.prompt;
    setIsEnhancing(true);
    void (async () => {
      let result = await enhancePrompt({
        environmentId,
        input: {
          prompt: originalPrompt,
          ...(cwd ? { cwd } : {}),
          ...(projectId ? { projectId } : {}),
        },
      });

      // Remote environments running official T3 Code lack `prompt.enhance`: read their
      // project files via standard upstream RPCs and enhance through the local fork server.
      if (
        result._tag === "Failure" &&
        !isAtomCommandInterrupted(result) &&
        localEnvironmentId !== null &&
        localEnvironmentId !== environmentId
      ) {
        const failure = squashAtomCommandFailure(result);
        if (isUnsupportedPromptEnhanceError(failure, thrownErrorMessage(failure, messages))) {
          const contextResult =
            cwd !== null
              ? await collectPromptContext({
                  environmentId,
                  input: { cwd, prompt: originalPrompt },
                })
              : null;
          const projectContext =
            contextResult !== null && contextResult._tag === "Success"
              ? (contextResult.value ?? undefined)
              : undefined;
          result = await enhancePrompt({
            environmentId: localEnvironmentId,
            input: {
              prompt: originalPrompt,
              ...(projectContext !== undefined ? { projectContext } : {}),
            },
          });
        }
      }

      setIsEnhancing(false);

      if (result._tag === "Failure") {
        if (isAtomCommandInterrupted(result)) return;
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Could not enhance prompt`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        });
        return;
      }

      const currentPrompt = readComposerDraftPrompt(draftTarget) ?? "";
      // Do not overwrite if the user already changed or cleared the draft while waiting.
      if (currentPrompt !== originalPrompt) {
        return;
      }

      const enhanced = result.value.enhancedPrompt;
      onReplacePrompt(enhanced);
      const toastId = toastManager.add({
        type: "success",
        title: gt`Prompt enhanced`,
        actionProps: {
          children: gt`Undo`,
          onClick: () => {
            onReplacePrompt(originalPrompt);
            toastManager.close(toastId);
          },
        },
      });
    })();
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={isButtonDisabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={handleEnhance}
          aria-label={label}
        />
      }
      label={label}
    >
      {isEnhancing ? <Spinner size="sm" /> : <Wand2Icon />}
    </SharedTooltipTrigger>
  );
}
