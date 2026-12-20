import type { ReactNode } from "react";
import { CloudDownloadIcon, CloudUploadIcon, GitCommitIcon } from "lucide-react";
import { T, useGT } from "gt-react";

import type { GitActionIconName } from "@t3tools/client-runtime/state/vcs";
import { cn } from "~/lib/utils";
import type { getSourceControlPresentation } from "~/sourceControlPresentation";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ThreadDetailsControl } from "./chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./chat/threadDetailsPanelStyles";
import type {
  DirectGitActionsModel,
  DirectGitButton,
  DirectGitButtonExecution,
} from "./gitDirectActions.logic";

type IconComponent = ReturnType<typeof getSourceControlPresentation>["Icon"];

function DirectGitActionIcon({
  icon,
  SourceControlIcon,
}: {
  readonly icon: GitActionIconName;
  readonly SourceControlIcon: IconComponent;
}) {
  if (icon === "commit") {
    return <GitCommitIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  if (icon === "push") {
    return (
      <CloudUploadIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    );
  }
  return <SourceControlIcon className="size-3.5 shrink-0 text-muted-foreground" />;
}

function DirectGitActionButton({
  button,
  SourceControlIcon,
  onExecute,
}: {
  readonly button: DirectGitButton;
  readonly SourceControlIcon: IconComponent;
  readonly onExecute: (execution: DirectGitButtonExecution) => void;
}) {
  const content = (
    <>
      <DirectGitActionIcon icon={button.icon} SourceControlIcon={SourceControlIcon} />
      <span className={cn("truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>{button.label}</span>
    </>
  );

  if (button.disabled || button.execution === null) {
    return (
      <Popover>
        <PopoverTrigger
          openOnHover
          render={
            <ThreadDetailsControl aria-disabled="true" part="action" size="xs" variant="ghost" />
          }
        >
          {content}
        </PopoverTrigger>
        <PopoverPopup tooltipStyle side="bottom" align="center">
          {button.disabledReason ?? button.tooltip}
        </PopoverPopup>
      </Popover>
    );
  }

  const execution = button.execution;
  return (
    <SharedTooltipTrigger
      render={
        <ThreadDetailsControl
          data-toolbar-control=""
          part="action"
          tone="primary"
          size="xs"
          variant="ghost"
          onClick={() => onExecute(execution)}
        />
      }
      label={button.tooltip}
    >
      {content}
    </SharedTooltipTrigger>
  );
}

export function GitDirectActionsRow({
  ariaLabel,
  model,
  SourceControlIcon,
  progressContent,
  progressLabelId,
  onCancelProgress,
  inlineSuccessContent,
  gitStatusError,
  onExecute,
  onPull,
  onRefreshStatus,
}: {
  readonly ariaLabel: string;
  readonly model: DirectGitActionsModel;
  readonly SourceControlIcon: IconComponent;
  readonly progressContent: ReactNode;
  readonly progressLabelId: string;
  readonly onCancelProgress?: (() => void) | undefined;
  readonly inlineSuccessContent: ReactNode;
  readonly gitStatusError: string | null;
  readonly onExecute: (execution: DirectGitButtonExecution) => void;
  readonly onPull: () => void;
  readonly onRefreshStatus: () => void;
}) {
  const gt = useGT();
  const hasEnabledButton = model.buttons.some((button) => !button.disabled);

  if (progressContent !== null) {
    return (
      <div
        role="group"
        aria-label={ariaLabel}
        className="flex w-full shrink-0 items-center rounded-lg bg-black/[0.035] dark:bg-white/[0.055]"
      >
        <ThreadDetailsControl
          aria-labelledby={progressLabelId}
          part="primary"
          panel
          multiline
          disabled
          size="xs"
          variant="ghost"
        >
          {progressContent}
        </ThreadDetailsControl>
        {onCancelProgress ? (
          <div className="flex h-8 shrink-0 items-center self-start overflow-clip pe-2">
            <Button
              size="xs"
              variant="ghost-destructive"
              aria-describedby={progressLabelId}
              onClick={onCancelProgress}
            >
              <T>Cancel</T>
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className="flex w-full shrink-0 flex-col gap-1"
      onPointerEnter={hasEnabledButton ? undefined : onRefreshStatus}
      onFocus={hasEnabledButton ? undefined : onRefreshStatus}
    >
      {inlineSuccessContent !== null ? (
        <ThreadDetailsControl part="row" multiline disabled size="xs" variant="ghost">
          {inlineSuccessContent}
        </ThreadDetailsControl>
      ) : null}
      <div role="group" aria-label={ariaLabel} className="grid w-full grid-cols-3 gap-1">
        {model.buttons.map((button) => (
          <DirectGitActionButton
            key={button.id}
            button={button}
            SourceControlIcon={SourceControlIcon}
            onExecute={onExecute}
          />
        ))}
      </div>
      {model.showPullButton ? (
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              data-toolbar-control=""
              part="row"
              tone="primary"
              size="xs"
              variant="ghost"
              onClick={onPull}
            />
          }
          label={gt`Pull latest changes from upstream`}
        >
          <CloudDownloadIcon aria-hidden="true" className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          <span className={cn("truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
            {model.pullLabel}
          </span>
        </SharedTooltipTrigger>
      ) : null}
      {gitStatusError ? (
        <p className="px-2 py-1 text-xs text-destructive">{gitStatusError}</p>
      ) : null}
    </div>
  );
}
