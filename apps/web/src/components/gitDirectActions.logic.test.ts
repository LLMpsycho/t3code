import type { VcsStatusResult } from "@t3tools/contracts/git";
import { describe, expect, it } from "vite-plus/test";

import { resolveDirectGitActions } from "./gitDirectActions.logic";

function status(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feature/test",
    hasWorkingTreeChanges: false,
    workingTree: {
      files: [],
      insertions: 0,
      deletions: 0,
    },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    pr: null,
    ...overrides,
  };
}

describe("resolveDirectGitActions", () => {
  it("enables Commit, Push (commit_push), and PR (commit_push_pr) when working tree has changes", () => {
    const model = resolveDirectGitActions({
      gitStatus: status({ hasWorkingTreeChanges: true }),
      isBusy: false,
      canWriteSourceControl: true,
      hasPrimaryRemote: true,
    });

    expect(model.buttons.map((b) => [b.id, b.disabled, b.execution])).toEqual([
      ["commit", false, { kind: "open_commit_dialog" }],
      ["push", false, { kind: "run_action", action: "commit_push" }],
      ["pr", false, { kind: "run_action", action: "commit_push_pr" }],
    ]);
    expect(model.showPullButton).toBe(false);
  });

  it("enables Push and PR when commits are ahead on a clean tree", () => {
    const model = resolveDirectGitActions({
      gitStatus: status({ aheadCount: 2, aheadOfDefaultCount: 2 }),
      isBusy: false,
      canWriteSourceControl: true,
      hasPrimaryRemote: true,
    });

    expect(model.buttons.map((b) => [b.id, b.disabled, b.execution])).toEqual([
      ["commit", true, null],
      ["push", false, { kind: "run_action", action: "push" }],
      ["pr", false, { kind: "run_action", action: "create_pr" }],
    ]);
  });

  it("opens existing PR when one is already open while keeping Commit and Push active", () => {
    const model = resolveDirectGitActions({
      gitStatus: status({
        hasWorkingTreeChanges: true,
        pr: {
          number: 42,
          title: "Fix",
          url: "https://example.com/pr/42",
          baseRef: "main",
          headRef: "feature/test",
          state: "open",
        },
      }),
      isBusy: false,
      canWriteSourceControl: true,
      hasPrimaryRemote: true,
    });

    expect(model.buttons.map((b) => [b.id, b.disabled, b.execution])).toEqual([
      ["commit", false, { kind: "open_commit_dialog" }],
      ["push", false, { kind: "run_action", action: "commit_push" }],
      ["pr", false, { kind: "open_pr", url: "https://example.com/pr/42" }],
    ]);
  });

  it("shows Pull when behind upstream and keeps Commit available for local changes", () => {
    const model = resolveDirectGitActions({
      gitStatus: status({ hasWorkingTreeChanges: true, behindCount: 1 }),
      isBusy: false,
      canWriteSourceControl: true,
      hasPrimaryRemote: true,
    });

    expect(model.showPullButton).toBe(true);
    expect(model.buttons.map((b) => [b.id, b.disabled])).toEqual([
      ["commit", false],
      ["push", true],
      ["pr", true],
    ]);
  });

  it("routes Push and PR to publish when no remote exists", () => {
    const model = resolveDirectGitActions({
      gitStatus: status({ hasUpstream: false, hasPrimaryRemote: false, aheadCount: 1 }),
      isBusy: false,
      canWriteSourceControl: true,
      hasPrimaryRemote: false,
    });

    expect(model.buttons.map((b) => [b.id, b.disabled, b.execution])).toEqual([
      ["commit", true, null],
      ["push", false, { kind: "open_publish" }],
      ["pr", false, { kind: "open_publish" }],
    ]);
  });
});
