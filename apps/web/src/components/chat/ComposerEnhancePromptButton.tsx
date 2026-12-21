import { useState } from "react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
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
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";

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
  const [isEnhancing, setIsEnhancing] = useState(false);
  const enhancePrompt = useAtomCommand(projectEnvironment.enhancePrompt, {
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
      const result = await enhancePrompt({
        environmentId,
        input: {
          prompt: originalPrompt,
          ...(cwd ? { cwd } : {}),
          ...(projectId ? { projectId } : {}),
        },
      });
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
