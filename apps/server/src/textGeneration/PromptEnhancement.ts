import {
  PromptEnhanceError,
  type PromptEnhanceInput,
  type PromptEnhanceResult,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSettings from "../serverSettings.ts";
import * as WorkspaceEntries from "../workspace/WorkspaceEntries.ts";
import * as TextGeneration from "./TextGeneration.ts";

const MAX_FILE_TREE_ENTRIES = 180;
const MAX_KEYWORD_SEARCHES = 4;
const MAX_KEYWORD_RESULTS = 12;
const MAX_EXPLICIT_FILE_READS = 4;
const MAX_EXPLICIT_FILE_CHARS = 4_000;
const MAX_GUIDE_FILE_CHARS = 3_000;
const MAX_TOTAL_CONTEXT_CHARS = 20_000;

const PROJECT_GUIDE_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "CONCEPTS.md",
  "package.json",
  "Cargo.toml",
  "pyproject.toml",
  "go.mod",
  "README.md",
] as const;

const SENSITIVE_FILE_PATTERN =
  /(?:^|\/)(?:\.env(?:\.|$)|.*\.pem$|.*\.key$|.*\.p12$|.*\.pfx$|id_rsa|id_ed25519|credentials|secrets?\.)/i;

const STOP_WORDS = new Set([
  "that",
  "this",
  "with",
  "from",
  "have",
  "will",
  "make",
  "sure",
  "when",
  "where",
  "what",
  "which",
  "into",
  "then",
  "than",
  "them",
  "they",
  "there",
  "their",
  "about",
  "should",
  "could",
  "would",
  "need",
  "want",
  "please",
  "based",
  "project",
  "files",
  "file",
  "code",
  "change",
  "changes",
  "update",
  "create",
  "remove",
  "delete",
  "button",
  "click",
]);

export function extractPromptKeywords(prompt: string): ReadonlyArray<string> {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const match of prompt.matchAll(/[A-Za-z][A-Za-z0-9_-]{3,}/g)) {
    const token = match[0];
    const lower = token.toLowerCase();
    if (STOP_WORDS.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    keywords.push(token);
    if (keywords.length >= MAX_KEYWORD_SEARCHES) break;
  }
  return keywords;
}

export function extractPromptFileReferences(prompt: string): ReadonlyArray<string> {
  const seen = new Set<string>();
  const refs: string[] = [];
  const add = (raw: string) => {
    const cleaned = raw.replace(/^@+/, "").replace(/[),.;:!?]+$/, "");
    if (!cleaned || cleaned.startsWith("/") || cleaned.includes("..")) return;
    if (SENSITIVE_FILE_PATTERN.test(cleaned) || seen.has(cleaned)) return;
    seen.add(cleaned);
    refs.push(cleaned);
  };

  for (const match of prompt.matchAll(/@([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)/g)) {
    if (match[1]) add(match[1]);
  }
  for (const match of prompt.matchAll(/(?:^|\s)([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)/g)) {
    if (match[1]) add(match[1]);
  }
  return refs.slice(0, MAX_EXPLICIT_FILE_READS);
}

interface PromptProjectContext {
  readonly fileTree: ReadonlyArray<string>;
  readonly matchedFiles: ReadonlyArray<string>;
  readonly excerpts: ReadonlyArray<{ readonly path: string; readonly content: string }>;
}

function buildPromptEnhancementPrompt(
  draftPrompt: string,
  context: PromptProjectContext | null,
): string {
  const sections: string[] = [
    "You are an expert software engineer refining a developer's draft prompt before it is sent to a coding agent.",
    "Logically enhance the prompt using the real project structure and files below:",
    "- Preserve the user's exact goal, scope, intent, and language. Never invent unrelated features or change what the user asked for.",
    "- Ground vague references in the actual file paths, components, modules, scripts, and conventions visible in the project context. Keep any existing @path mentions intact.",
    "- Organize ambiguous or multi-part requests into clear, concrete requirements, edge cases, and expected behavior or verification steps without unnecessary verbosity.",
    "- Output only the enhanced prompt text, ready to send directly to a coding agent. Do not add preambles, explanations, or surrounding quotes.",
    "",
    "<user_prompt>",
    draftPrompt,
    "</user_prompt>",
  ];

  if (context !== null) {
    if (context.matchedFiles.length > 0) {
      sections.push(
        "",
        "<likely_relevant_files>",
        ...context.matchedFiles,
        "</likely_relevant_files>",
      );
    }
    if (context.fileTree.length > 0) {
      sections.push("", "<project_files>", ...context.fileTree, "</project_files>");
    }
    if (context.excerpts.length > 0) {
      sections.push("", "<file_excerpts>");
      for (const excerpt of context.excerpts) {
        sections.push(`<file path="${excerpt.path}">`, excerpt.content, "</file>");
      }
      sections.push("</file_excerpts>");
    }
  }

  return sections.join("\n");
}

function isSensitivePath(relativePath: string): boolean {
  return SENSITIVE_FILE_PATTERN.test(relativePath.replaceAll("\\", "/"));
}

function truncateExcerpt(content: string, maxChars: number): string {
  if (content.length <= maxChars) return content;
  return `${content.slice(0, maxChars)}\n... [truncated]`;
}

export class PromptEnhancement extends Context.Service<
  PromptEnhancement,
  {
    readonly enhance: (
      input: PromptEnhanceInput,
    ) => Effect.Effect<PromptEnhanceResult, PromptEnhanceError>;
  }
>()("t3/textGeneration/PromptEnhancement") {}

const make = Effect.gen(function* () {
  const textGeneration = yield* TextGeneration.TextGeneration;
  const workspaceEntries = yield* WorkspaceEntries.WorkspaceEntries;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const readBoundedWorkspaceFile = Effect.fn("PromptEnhancement.readBoundedWorkspaceFile")(
    function* (cwd: string, relativePath: string, maxChars: number) {
      if (isSensitivePath(relativePath)) return null;
      const root = path.resolve(cwd);
      const resolved = path.resolve(root, relativePath);
      if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return null;
      const content = yield* fileSystem
        .readFileString(resolved)
        .pipe(Effect.orElseSucceed(() => null));
      if (content === null || content.includes("\u0000")) return null;
      const trimmed = content.trim();
      if (trimmed.length === 0) return null;
      return truncateExcerpt(trimmed, maxChars);
    },
  );

  const collectProjectContext = Effect.fn("PromptEnhancement.collectProjectContext")(function* (
    cwd: string,
    draftPrompt: string,
  ): Effect.fn.Return<PromptProjectContext | null> {
    const exists = yield* fileSystem.exists(cwd).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return null;

    const treeResult = yield* workspaceEntries
      .search({ cwd, query: "", limit: MAX_FILE_TREE_ENTRIES })
      .pipe(Effect.orElseSucceed(() => null));
    const fileTree = (treeResult?.entries ?? [])
      .map((entry) => entry.path)
      .filter((entryPath) => !isSensitivePath(entryPath));

    const matchedSet = new Set<string>();
    for (const keyword of extractPromptKeywords(draftPrompt)) {
      const searchResult = yield* workspaceEntries
        .search({ cwd, query: keyword, limit: MAX_KEYWORD_RESULTS })
        .pipe(Effect.orElseSucceed(() => null));
      for (const entry of searchResult?.entries ?? []) {
        if (!isSensitivePath(entry.path)) matchedSet.add(entry.path);
      }
    }

    const excerpts: Array<{ readonly path: string; readonly content: string }> = [];
    const seenExcerptPaths = new Set<string>();
    let budget = MAX_TOTAL_CONTEXT_CHARS;

    const addExcerpt = Effect.fnUntraced(function* (relativePath: string, maxChars: number) {
      if (budget <= 0 || seenExcerptPaths.has(relativePath)) return;
      const limit = Math.min(maxChars, budget);
      const content = yield* readBoundedWorkspaceFile(cwd, relativePath, limit);
      if (content === null) return;
      seenExcerptPaths.add(relativePath);
      excerpts.push({ path: relativePath, content });
      budget -= content.length;
    });

    for (const ref of extractPromptFileReferences(draftPrompt)) {
      yield* addExcerpt(ref, MAX_EXPLICIT_FILE_CHARS);
    }

    for (const guidePath of PROJECT_GUIDE_FILES) {
      if (budget <= 0) break;
      yield* addExcerpt(guidePath, MAX_GUIDE_FILE_CHARS);
    }

    const matchedFiles = [...matchedSet].slice(0, 40);
    if (fileTree.length === 0 && matchedFiles.length === 0 && excerpts.length === 0) {
      return null;
    }

    return { fileTree, matchedFiles, excerpts };
  });

  return PromptEnhancement.of({
    enhance: Effect.fn("PromptEnhancement.enhance")(function* (input) {
      const settings = yield* serverSettings.getSettings.pipe(
        Effect.mapError(
          (cause) =>
            new PromptEnhanceError({
              detail: "Could not read server model settings.",
              cause,
            }),
        ),
      );

      const context = input.cwd ? yield* collectProjectContext(input.cwd, input.prompt) : null;
      const generationCwd =
        input.cwd ??
        (yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-prompt-enhance-" }).pipe(
          Effect.mapError(
            (cause) =>
              new PromptEnhanceError({
                detail: "Could not prepare a temporary working directory.",
                cause,
              }),
          ),
        ));

      const generated = yield* textGeneration
        .generatePromptEnhancement({
          cwd: generationCwd,
          prompt: buildPromptEnhancementPrompt(input.prompt, context),
          modelSelection: input.modelSelection ?? settings.textGenerationModelSelection,
          projectId: input.projectId ?? null,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new PromptEnhanceError({
                detail: cause.detail,
                cause,
              }),
          ),
        );

      const enhancedPrompt = generated.enhancedPrompt.trim();
      if (enhancedPrompt.length === 0) {
        return yield* new PromptEnhanceError({
          detail: "The model returned an empty enhanced prompt.",
        });
      }

      return { enhancedPrompt };
    }, Effect.scoped),
  });
});

export const layer = Layer.effect(PromptEnhancement, make);
