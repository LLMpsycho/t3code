export const MAX_PROMPT_CONTEXT_FILE_TREE_ENTRIES = 180;
const MAX_PROMPT_CONTEXT_KEYWORD_SEARCHES = 4;
export const MAX_PROMPT_CONTEXT_KEYWORD_RESULTS = 12;
const MAX_PROMPT_CONTEXT_EXPLICIT_FILE_READS = 4;
export const MAX_PROMPT_CONTEXT_EXPLICIT_FILE_CHARS = 4_000;
export const MAX_PROMPT_CONTEXT_GUIDE_FILE_CHARS = 3_000;
export const MAX_PROMPT_CONTEXT_TOTAL_CHARS = 20_000;

export const PROMPT_CONTEXT_GUIDE_FILES = [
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

export function isSensitivePromptContextPath(relativePath: string): boolean {
  return SENSITIVE_FILE_PATTERN.test(relativePath.replaceAll("\\", "/"));
}

export function truncatePromptContextExcerpt(content: string, maxChars: number): string {
  if (content.length <= maxChars) return content;
  return `${content.slice(0, maxChars)}\n... [truncated]`;
}

export function extractPromptKeywords(prompt: string): ReadonlyArray<string> {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const match of prompt.matchAll(/[A-Za-z][A-Za-z0-9_-]{3,}/g)) {
    const token = match[0];
    const lower = token.toLowerCase();
    if (STOP_WORDS.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    keywords.push(token);
    if (keywords.length >= MAX_PROMPT_CONTEXT_KEYWORD_SEARCHES) break;
  }
  return keywords;
}

export function extractPromptFileReferences(prompt: string): ReadonlyArray<string> {
  const seen = new Set<string>();
  const refs: string[] = [];
  const add = (raw: string) => {
    const cleaned = raw.replace(/^@+/, "").replace(/[),.;:!?]+$/, "");
    if (!cleaned || cleaned.startsWith("/") || cleaned.includes("..")) return;
    if (isSensitivePromptContextPath(cleaned) || seen.has(cleaned)) return;
    seen.add(cleaned);
    refs.push(cleaned);
  };

  for (const match of prompt.matchAll(/@([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)/g)) {
    if (match[1]) add(match[1]);
  }
  for (const match of prompt.matchAll(/(?:^|\s)([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)/g)) {
    if (match[1]) add(match[1]);
  }
  return refs.slice(0, MAX_PROMPT_CONTEXT_EXPLICIT_FILE_READS);
}
