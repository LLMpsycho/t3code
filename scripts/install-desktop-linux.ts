#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as HostProcess from "@t3tools/shared/HostProcess";
import desktopPackageJson from "../apps/desktop/package.json" with { type: "json" };

const LinuxArch = Schema.Literals(["x64", "arm64"]);
type LinuxArch = typeof LinuxArch.Type;

export class LocalInstallError extends Schema.TaggedError<LocalInstallError>()(
  "LocalInstallError",
  {
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export function appImageArchFor(arch: LinuxArch): string {
  return arch === "x64" ? "x86_64" : "arm64";
}

const resolveRepoRoot = Effect.gen(function* () {
  const path = yield* Path.Path;
  return yield* path.fromFileUrl(new URL("..", import.meta.url));
});

const resolveDefaultTargetPath = Effect.fn("installDesktopLinux.resolveDefaultTargetPath")(
  function* (arch: LinuxArch) {
    const path = yield* Path.Path;
    const home = yield* HostProcess.HomeDirectory;
    return path.join(
      home,
      ".local",
      "share",
      "T3Code",
      `T3-Code-${appImageArchFor(arch)}.AppImage`,
    );
  },
);

const checkLibsecretInstalled = Effect.fn("installDesktopLinux.checkLibsecretInstalled")(
  function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make("pkg-config", ["--exists", "libsecret-1"], {
        stdout: "ignore",
        stderr: "ignore",
      }),
    );
    const exitCode = Number(yield* child.exitCode);
    if (exitCode !== 0) {
      return yield* new LocalInstallError({
        reason:
          "Missing system library 'libsecret-1'. Install it once before building (Debian/Ubuntu/Kali: sudo apt-get install -y libsecret-1-dev).",
      });
    }
  },
  Effect.scoped,
);

const runDesktopBuild = Effect.fn("installDesktopLinux.runDesktopBuild")(function* (input: {
  readonly repoRoot: string;
  readonly arch: LinuxArch;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const nodePath = yield* HostProcess.ExecutablePath;
  const baseEnv = yield* HostProcess.Environment;
  const hostGlibc = yield* HostProcess.GlibcVersion;
  const buildScript = path.join(input.repoRoot, "scripts", "build-desktop-artifact.ts");
  const child = yield* spawner.spawn(
    ChildProcess.make(
      nodePath,
      [buildScript, "--platform", "linux", "--target", "AppImage", "--arch", input.arch],
      {
        cwd: input.repoRoot,
        env: {
          ...baseEnv,
          ...(hostGlibc && !baseEnv.T3CODE_LINUX_GLIBC_CEILING
            ? { T3CODE_LINUX_GLIBC_CEILING: hostGlibc }
            : {}),
        },
        stdout: "inherit",
        stderr: "inherit",
      },
    ),
  );
  const exitCode = Number(yield* child.exitCode);
  if (exitCode !== 0) {
    return yield* new LocalInstallError({
      reason: `Linux desktop build failed with exit code ${exitCode}.`,
    });
  }
}, Effect.scoped);

export const findBuiltAppImage = Effect.fn("installDesktopLinux.findBuiltAppImage")(
  function* (input: {
    readonly releaseDir: string;
    readonly arch: LinuxArch;
    readonly expectedVersion?: string;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const appImageArch = appImageArchFor(input.arch);
    const version = input.expectedVersion ?? desktopPackageJson.version;

    const expectedPath = path.join(input.releaseDir, `T3-Code-${version}-${appImageArch}.AppImage`);
    if (yield* fs.exists(expectedPath)) {
      return expectedPath;
    }

    if (!(yield* fs.exists(input.releaseDir))) {
      return yield* new LocalInstallError({
        reason: `Release directory does not exist: ${input.releaseDir}`,
      });
    }

    const suffix = `-${appImageArch}.AppImage`;
    const entries = (yield* fs.readDirectory(input.releaseDir)).filter(
      (name) => name.startsWith("T3-Code-") && name.endsWith(suffix),
    );
    if (entries.length === 0) {
      return yield* new LocalInstallError({
        reason: `No built AppImage matching T3-Code-*${suffix} found in ${input.releaseDir}.`,
      });
    }

    let newestPath = path.join(input.releaseDir, entries[0]!);
    let newestMtime = -1;
    for (const name of entries) {
      const candidate = path.join(input.releaseDir, name);
      const info = yield* fs.stat(candidate);
      const mtimeMs = Option.match(info.mtime, {
        onNone: () => 0,
        onSome: (date) => date.getTime(),
      });
      if (mtimeMs >= newestMtime) {
        newestMtime = mtimeMs;
        newestPath = candidate;
      }
    }
    return newestPath;
  },
);

export const installAppImageAtomically = Effect.fn("installDesktopLinux.installAppImageAtomically")(
  function* (input: { readonly sourcePath: string; readonly targetPath: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const targetDir = path.dirname(input.targetPath);

    yield* fs.makeDirectory(targetDir, { recursive: true });
    // Stage in targetDir so rename is atomic on the same filesystem without disrupting a running AppImage.
    const stagingDir = yield* fs.makeTempDirectoryScoped({
      directory: targetDir,
      prefix: ".t3code-install-",
    });
    const stagedFile = path.join(stagingDir, path.basename(input.targetPath));
    yield* fs.copyFile(input.sourcePath, stagedFile);
    yield* fs.chmod(stagedFile, 0o755);
    yield* fs.rename(stagedFile, input.targetPath);
  },
  Effect.scoped,
);

export const installDesktopLinux = Effect.fn("installDesktopLinux")(function* (input: {
  readonly arch: LinuxArch;
  readonly skipBuild: boolean;
  readonly dryRun: boolean;
  readonly targetPath: Option.Option<string>;
}) {
  const platform = yield* HostProcess.Platform;
  if (platform !== "linux") {
    return yield* new LocalInstallError({
      reason: `install:desktop:linux only supports Linux (detected ${platform}).`,
    });
  }

  const path = yield* Path.Path;
  const repoRoot = yield* resolveRepoRoot;
  const releaseDir = path.join(repoRoot, "release");
  const targetPath = Option.isSome(input.targetPath)
    ? path.resolve(input.targetPath.value)
    : yield* resolveDefaultTargetPath(input.arch);

  if (!input.skipBuild) {
    yield* checkLibsecretInstalled();
    if (input.dryRun) {
      yield* Console.log(
        `[dry-run] Would build Linux ${input.arch} AppImage and replace ${targetPath}`,
      );
      return;
    }
    yield* runDesktopBuild({ repoRoot, arch: input.arch });
  }

  const sourcePath = yield* findBuiltAppImage({ releaseDir, arch: input.arch });
  if (input.dryRun) {
    yield* Console.log(`[dry-run] Would install ${sourcePath} -> ${targetPath}`);
    return;
  }

  yield* installAppImageAtomically({ sourcePath, targetPath });
  yield* Console.log(`Installed ${sourcePath} -> ${targetPath}`);
  yield* Console.log("Restart T3 Code if it is currently running to load the updated AppImage.");
});

const command = Command.make(
  "install-desktop-linux",
  {
    arch: Flag.Literals("arch", LinuxArch.literals).pipe(
      Flag.withDescription("Target Linux architecture (x64 or arm64)."),
      Flag.withDefault("x64" as const),
    ),
    skipBuild: Flag.Boolean("skip-build").pipe(
      Flag.withDescription(
        "Install the latest AppImage already built in release/ without rebuilding.",
      ),
      Flag.withDefault(false),
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Print the planned build and install paths without modifying files."),
      Flag.withDefault(false),
    ),
    targetPath: Flag.String("target-path").pipe(
      Flag.withDescription(
        "Destination AppImage path (defaults to ~/.local/share/T3Code/T3-Code-<arch>.AppImage).",
      ),
      Flag.optional,
    ),
  },
  (options) => installDesktopLinux(options),
).pipe(
  Command.withDescription(
    "Build the Linux desktop AppImage from this fork and replace the local install in place.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: desktopPackageJson.version }).pipe(
    Effect.provide(Layer.mergeAll(NodeServices.layer, Logger.layer([Logger.consolePretty()]))),
    NodeRuntime.runMain,
  );
}
