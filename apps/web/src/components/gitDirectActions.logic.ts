import type { GitStackedAction, VcsStatusResult } from "@t3tools/contracts/git";
import {
  changeRequestTerminologyFor,
  type GitActionIconName,
} from "@t3tools/client-runtime/state/vcs";
import { mSource, msg, select } from "gt-react";
import type { MessageResolver } from "../i18n/messages";
import { changeRequestTermKind } from "./pullRequest/changeRequestTerm";

export type DirectGitButtonId = "commit" | "push" | "pr";

export type DirectGitButtonExecution =
  | { readonly kind: "open_commit_dialog" }
  | { readonly kind: "run_action"; readonly action: GitStackedAction }
  | { readonly kind: "open_publish" }
  | { readonly kind: "open_pr"; readonly url: string };

export interface DirectGitButton {
  readonly id: DirectGitButtonId;
  readonly label: string;
  readonly tooltip: string;
  readonly icon: GitActionIconName;
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  readonly execution: DirectGitButtonExecution | null;
}

export interface DirectGitActionsModel {
  readonly buttons: readonly [DirectGitButton, DirectGitButton, DirectGitButton];
  readonly showPullButton: boolean;
  readonly pullLabel: string;
}

export function resolveDirectGitActions(
  input: {
    readonly gitStatus: VcsStatusResult | null;
    readonly isBusy: boolean;
    readonly canWriteSourceControl: boolean;
    readonly hasPrimaryRemote: boolean;
  },
  resolve: MessageResolver = mSource,
): DirectGitActionsModel {
  const { gitStatus, isBusy, canWriteSourceControl, hasPrimaryRemote } = input;
  const terminology = changeRequestTerminologyFor(gitStatus);
  const term = changeRequestTermKind(terminology);

  const hasBranch = gitStatus !== null && gitStatus.refName !== null;
  const hasChanges = gitStatus?.hasWorkingTreeChanges ?? false;
  const hasUpstream = gitStatus?.hasUpstream ?? false;
  const isAhead = (gitStatus?.aheadCount ?? 0) > 0;
  const isBehind = (gitStatus?.behindCount ?? 0) > 0;
  const isDiverged = isAhead && isBehind;
  const hasDefaultBranchDelta = (gitStatus?.aheadOfDefaultCount ?? gitStatus?.aheadCount ?? 0) > 0;
  const openPr = gitStatus?.pr?.state === "open" ? gitStatus.pr : null;
  const needsPublish = !hasUpstream && !hasPrimaryRemote;

  const noWriteReason = !canWriteSourceControl
    ? resolve(msg("This connection cannot change source control."))
    : null;
  const busyReason = isBusy ? resolve(msg("Git action in progress.")) : null;
  const unavailableReason = gitStatus === null ? resolve(msg("Git status is unavailable.")) : null;

  const commitLabel = resolve(msg({ context: "verb, git action" })`Commit`);
  const commitDisabledReason =
    noWriteReason ??
    busyReason ??
    unavailableReason ??
    (!hasChanges ? resolve(msg("Worktree is clean. Make changes before committing.")) : null);
  const commitButton: DirectGitButton = {
    id: "commit",
    label: commitLabel,
    tooltip: commitDisabledReason ?? commitLabel,
    icon: "commit",
    disabled: commitDisabledReason !== null,
    disabledReason: commitDisabledReason,
    execution: commitDisabledReason === null ? { kind: "open_commit_dialog" } : null,
  };

  const pushLabel = resolve(msg({ context: "verb, git action" })`Push`);
  let pushDisabledReason: string | null = noWriteReason ?? busyReason ?? unavailableReason;
  let pushExecution: DirectGitButtonExecution | null = null;
  let pushTooltip = pushLabel;

  if (pushDisabledReason === null) {
    if (!hasBranch) {
      pushDisabledReason = resolve(msg("Detached HEAD: check out a branch before pushing."));
    } else if (needsPublish) {
      pushExecution = { kind: "open_publish" };
      pushTooltip = resolve(msg("Publish repository"));
    } else if (isBehind) {
      pushDisabledReason = resolve(msg("Branch is behind upstream. Pull/rebase before pushing."));
    } else if (hasChanges) {
      pushExecution = { kind: "run_action", action: "commit_push" };
      pushTooltip = resolve(msg("Commit & push"));
    } else if (isAhead) {
      pushExecution = { kind: "run_action", action: "push" };
      pushTooltip = pushLabel;
    } else {
      pushDisabledReason = resolve(msg("No local commits to push."));
    }
  }

  const pushButton: DirectGitButton = {
    id: "push",
    label: pushLabel,
    tooltip: pushDisabledReason ?? pushTooltip,
    icon: "push",
    disabled: pushDisabledReason !== null,
    disabledReason: pushDisabledReason,
    execution: pushExecution,
  };

  const prLabel = resolve(
    msg`${select(
      { term },
      {
        mr: "MR",
        cr: "CR",
        other: "PR",
      },
    )}`,
  );

  let prDisabledReason: string | null = null;
  let prExecution: DirectGitButtonExecution | null = null;
  let prTooltip = resolve(
    msg`Create ${select(
      { term },
      {
        mr: "MR",
        cr: "change request",
        other: "PR",
      },
    )}`,
  );

  if (openPr?.url) {
    prExecution = { kind: "open_pr", url: openPr.url };
    prTooltip = resolve(
      msg`Open ${select(
        { term },
        {
          mr: "MR",
          cr: "change request",
          other: "PR",
        },
      )} #${{ number: openPr.number }}`,
    );
  } else {
    prDisabledReason = noWriteReason ?? busyReason ?? unavailableReason;
    if (prDisabledReason === null) {
      if (!hasBranch) {
        prDisabledReason = resolve(
          msg`Detached HEAD: check out a branch before creating a ${select(
            { term },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )}.`,
        );
      } else if (needsPublish) {
        prExecution = { kind: "open_publish" };
        prTooltip = resolve(msg("Publish repository"));
      } else if (isBehind) {
        prDisabledReason = resolve(
          msg`Branch is behind upstream. Pull/rebase before creating a ${select(
            { term },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )}.`,
        );
      } else if (hasChanges) {
        prExecution = { kind: "run_action", action: "commit_push_pr" };
        prTooltip = resolve(
          msg`Commit, push & ${select(
            { term },
            {
              mr: "MR",
              cr: "change request",
              other: "PR",
            },
          )}`,
        );
      } else if (isAhead) {
        prExecution = { kind: "run_action", action: "create_pr" };
        prTooltip = resolve(
          msg`Push & create ${select(
            { term },
            {
              mr: "MR",
              cr: "change request",
              other: "PR",
            },
          )}`,
        );
      } else if (hasDefaultBranchDelta) {
        prExecution = { kind: "run_action", action: "create_pr" };
      } else {
        prDisabledReason = resolve(
          msg`No local commits to include in a ${select(
            { term },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )}.`,
        );
      }
    }
  }

  const prButton: DirectGitButton = {
    id: "pr",
    label: prLabel,
    tooltip: prDisabledReason ?? prTooltip,
    icon: "pr",
    disabled: prDisabledReason !== null,
    disabledReason: prDisabledReason,
    execution: prExecution,
  };

  return {
    buttons: [commitButton, pushButton, prButton],
    showPullButton:
      !isBusy &&
      canWriteSourceControl &&
      gitStatus !== null &&
      hasBranch &&
      isBehind &&
      !isDiverged,
    pullLabel: resolve(msg("Pull")),
  };
}
