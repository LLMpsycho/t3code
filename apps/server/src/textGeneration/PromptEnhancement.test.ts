import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "@effect/vitest";
import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";

import * as ServerSettings from "../serverSettings.ts";
import * as WorkspaceEntries from "../workspace/WorkspaceEntries.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as PromptEnhancement from "./PromptEnhancement.ts";
import * as TextGeneration from "./TextGeneration.ts";

describe("PromptEnhancement", () => {
  it("extracts prompt keywords and safe file references without traversal or secrets", () => {
    expect(
      PromptEnhancement.extractPromptKeywords(
        "fix ChatComposer attachment upload validation in @src/upload.ts",
      ),
    ).toEqual(["ChatComposer", "attachment", "upload", "validation"]);

    expect(
      PromptEnhancement.extractPromptFileReferences(
        "check @apps/web/src/ChatComposer.tsx, ../.env, .env.local, and packages/contracts/src/rpc.ts",
      ),
    ).toEqual(["apps/web/src/ChatComposer.tsx", "packages/contracts/src/rpc.ts"]);
  });

  it.effect("gathers project files and referenced excerpts while skipping sensitive files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-prompt-enhance-test-" });
      yield* fs.makeDirectory(path.join(root, "src"), { recursive: true });
      yield* fs.writeFileString(
        path.join(root, "package.json"),
        JSON.stringify({ name: "demo-app", scripts: { test: "vitest" } }),
      );
      yield* fs.writeFileString(
        path.join(root, "src/auth.ts"),
        "export function loginUser(email: string) { return email; }\n",
      );
      yield* fs.writeFileString(path.join(root, ".env"), "SECRET_API_KEY=do-not-leak\n");

      let capturedPrompt = "";
      const fakeTextGeneration = Layer.succeed(
        TextGeneration.TextGeneration,
        TextGeneration.TextGeneration.of(
          TextGenerationOperations.fromRunner("TestTextGeneration", (request) => {
            capturedPrompt = request.prompt;
            return TextGenerationOperations.decodeJsonReply(
              request,
              "TestTextGeneration",
              JSON.stringify({
                enhancedPrompt: "Update loginUser in src/auth.ts to validate email format.",
              }),
            );
          }),
        ),
      );

      const layer = PromptEnhancement.layer.pipe(
        Layer.provide(fakeTextGeneration),
        Layer.provide(ServerSettings.ServerSettingsService.layerTest()),
        Layer.provide(WorkspaceEntries.layer.pipe(Layer.provide(WorkspacePaths.layer))),
      );

      const result = yield* Effect.flatMap(PromptEnhancement.PromptEnhancement, (service) =>
        service.enhance({
          prompt: "improve loginUser in @src/auth.ts and check @.env",
          cwd: root,
        }),
      ).pipe(Effect.provide(layer));

      expect(result.enhancedPrompt).toBe(
        "Update loginUser in src/auth.ts to validate email format.",
      );
      expect(capturedPrompt).toContain("src/auth.ts");
      expect(capturedPrompt).toContain("export function loginUser");
      expect(capturedPrompt).toContain("demo-app");
      expect(capturedPrompt).not.toContain("do-not-leak");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("uses provided remote projectContext without needing a local checkout", () =>
    Effect.gen(function* () {
      let capturedPrompt = "";
      const fakeTextGeneration = Layer.succeed(
        TextGeneration.TextGeneration,
        TextGeneration.TextGeneration.of(
          TextGenerationOperations.fromRunner("TestTextGeneration", (request) => {
            capturedPrompt = request.prompt;
            return TextGenerationOperations.decodeJsonReply(
              request,
              "TestTextGeneration",
              JSON.stringify({
                enhancedPrompt: "Update remote api/handler.ts to return structured errors.",
              }),
            );
          }),
        ),
      );

      const layer = PromptEnhancement.layer.pipe(
        Layer.provide(fakeTextGeneration),
        Layer.provide(ServerSettings.ServerSettingsService.layerTest()),
        Layer.provide(WorkspaceEntries.layer.pipe(Layer.provide(WorkspacePaths.layer))),
      );

      const result = yield* Effect.flatMap(PromptEnhancement.PromptEnhancement, (service) =>
        service.enhance({
          prompt: "fix handler errors",
          projectContext: {
            fileTree: ["api/handler.ts", ".env"],
            matchedFiles: ["api/handler.ts"],
            excerpts: [
              { path: "api/handler.ts", content: "export function handle() {}" },
              { path: ".env", content: "SECRET=should-be-stripped" },
            ],
          },
        }),
      ).pipe(Effect.provide(layer));

      expect(result.enhancedPrompt).toBe(
        "Update remote api/handler.ts to return structured errors.",
      );
      expect(capturedPrompt).toContain("api/handler.ts");
      expect(capturedPrompt).toContain("export function handle()");
      expect(capturedPrompt).not.toContain("should-be-stripped");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
