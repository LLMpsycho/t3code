# Fork Build and Install Guide

This fork (`origin` -> `LLMpsycho/t3code`) builds a Linux desktop AppImage and replaces your local T3 Code installation in place while keeping your existing settings and data.

## One-time prerequisites

1. Install the `libsecret-1` development headers (needed to package the Linux AppImage):

   ```sh
   sudo apt-get update && sudo apt-get install -y libsecret-1-dev
   ```

2. Ensure Vite+ (`vp`) is loaded in your shell (new shells load it automatically; in an existing shell run):

   ```sh
   . ~/.config/vite-plus/env
   ```

3. Ensure `.env` exists in the repository root (gitignored) so local builds keep the same T3 Connect and relay configuration as official releases:

   ```sh
   cp -n .env.example .env
   ```

4. Install workspace dependencies after a fresh clone or dependency update:

   ```sh
   vp i
   ```

## Developing changes locally

Run from source before packaging an AppImage. Dev mode uses isolated state under `~/.t3/dev` and does not modify your live `~/.t3/userdata`:

```sh
vp run dev          # server + web UI
vp run dev:desktop  # Electron desktop app
```

Before installing or pushing changes, run the fast check suite for changed files:

```sh
vp run check:changed
```

## Build and install on demand

Build the Linux x64 AppImage from this fork and atomically replace `~/.local/share/T3Code/T3-Code-x86_64.AppImage` (no backup is created):

```sh
vp run install:desktop:linux
```

Restart T3 Code if it is already running so the new AppImage is loaded.

### Useful flags

```sh
vp run install:desktop:linux --dry-run      # check prerequisites and target path without changing files
vp run install:desktop:linux --skip-build   # install the latest AppImage already in release/
vp run install:desktop:linux --arch arm64   # build and install for Linux arm64
```

### Settings, CLI, and updates

- **Shared settings and data:** Packaged fork builds read and write `~/.t3/userdata` and `~/.config/t3code-v2`, matching the official install.
- **Desktop launcher and `t3` CLI:** `~/.local/bin/t3code`, your desktop menu entry, and `~/.t3/bin/t3` all run `~/.local/share/T3Code/T3-Code-x86_64.AppImage`, so they pick up the new build automatically.
- **Auto-updates:** Local unsigned builds have no GitHub publish feed configured, so official updates will not overwrite your fork.

## Syncing with upstream

Pull official updates from `upstream` (`pingdotgg/t3code`) into your fork:

```sh
git fetch upstream
git merge upstream/main
vp i
vp run install:desktop:linux
```
