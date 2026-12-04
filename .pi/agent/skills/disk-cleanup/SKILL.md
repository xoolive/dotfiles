---
name: disk-cleanup
description: Diagnose disk usage on macOS and Linux and safely reclaim space from verified caches, stale package downloads, and developer artifacts. Use for disk cleanup, large Library/app folders, pacman caches, uv/npm caches, Rust targets, node_modules, app VMs, or Xcode storage. Audit first, obtain scoped deletion approval, preserve compiled executables, and verify actual free-space gains.
compatibility: macOS or Linux with standard shell utilities; package-manager commands require their respective installed tools.
---

# Disk cleanup

Diagnose before deleting. Prefer a small, targeted cleanup over clearing every cache.

## Select the machine and platform

Confirm the requested machine/filesystem when several local or remote hosts are in context. Check connectivity and current usage rather than relying on a previous session. Read the matching reference before auditing or cleaning:

- **macOS:** `references/macos.md` — Library, application storage, Xcode, Homebrew, and BSD commands.
- **Linux:** `references/linux.md` — GNU commands, package archives, permissions, and process inspection.

The rules below apply to both platforms. Do not mix platform-specific paths or command flags.

## Local preferences

If `~/.pi/agent/skills-private/disk-cleanup.md` exists, read it for machine-specific preferences; it is not part of this shared skill. Otherwise ask about any preferences needed for the task. State units clearly; `df -h` and `du` commonly display binary units.

- Preserve documents, source files, lockfiles, settings, chat history, backups, installed tools, and persistent container data.
- **Preserve already compiled executables by default.** Prefer removing compiler intermediates rather than whole Rust target trees. Full `cargo clean` requires explicit approval that includes losing compiled executables.
- Keep running services and temporary research/experiment data unless explicitly approved for removal. A cache lock is not permission to stop its owner.
- Recheck current usage; sizes and cleanup approvals from previous sessions are not current facts or standing permission.

## 1. Audit and establish a baseline

Follow the requested scope. If the user names a directory, inventory that directory first, not just its familiar cache subfolders. Do not divert into unrelated projects. For a general cleanup, separately inspect caches, developer artifacts, package downloads, application cache leaves, logs, and Trash using the platform reference.

Use bounded read-only scans. A depth limit limits output, not traversal time: use a tool timeout, typically 60–120 seconds. Avoid a slow whole-home scan before checking likely large locations. Save stdout/stderr separately, capture scan exit statuses before sorting, and keep audit reports outside the trees being inspected. Do not discard errors or let a successful pipeline hide a failed scan. After a timeout, inspect partial results rather than restarting an unbounded scan. Report inaccessible paths as coverage limitations, not empty directories; do not escalate privileges or bypass privacy restrictions merely to finish an audit.

Refine the largest directories until the actual leaf consuming space is known. Report large consumers even when they must be preserved, and separately rank actionable candidates. Do not call an entire application-support, container, or VM directory reclaimable. Avoid opening personal document contents when directory names and metadata suffice.

Record available space with `df` immediately before approved cleanup, not only before a long audit; use `df -k` for exact GB/GiB comparisons. `du -k` reports allocated KiB: multiply by 1024 / 1e9 for decimal GB or divide by 1048576 for GiB. Never add a parent total to its children. Separate invocations can double-count hardlinked data. Sharing, compression, snapshots, and sparse files can make file sizes differ from reclaimable space; do not use logical length as the cleanup estimate.

## 2. Inspect developer artifacts when in scope

For general developer-disk cleanup, inspect whole artifact trees, not just directories literally named `build`. Rust's `target` often dwarfs its `build` subdirectory. A request limited to another directory does not authorize an unrelated repository audit.

Inventory outer artifact directories without following symlinks or counting their children again. For example, run this bounded read-only inventory in bash, with the report directory outside the code tree:

```bash
# Set CODE_DIRECTORY to the user's chosen code directory first.
: "${CODE_DIRECTORY:?set CODE_DIRECTORY first}"
audit_dir=$(mktemp -d "${TMPDIR:-/tmp}/build-audit.XXXXXX")
find "$CODE_DIRECTORY" -type d \
  \( -name .git -o -name .venv -o -name venv \) -prune -o \
  -type d \( -name target -o -name node_modules -o -name build -o -name _build -o -name dist -o -name .next \) \
  -prune -print0 > "$audit_dir/paths.nul" 2> "$audit_dir/find-errors.txt"
find_status=$?
if [ "$find_status" -eq 0 ] && [ -s "$audit_dir/paths.nul" ]; then
  xargs -0 du -sk < "$audit_dir/paths.nul" \
    > "$audit_dir/usage-kib.txt" 2> "$audit_dir/du-errors.txt"
  du_status=$?
  printf 'du exit status: %s\n' "$du_status"
  sort -nr "$audit_dir/usage-kib.txt" | head -35
fi
printf 'find exit status: %s; reports: %s\n' "$find_status" "$audit_dir"
```

A directory name does not prove that it is disposable: `dist`, `build`, and `target` can contain tracked or manually maintained files. Check repository context first.

- **Rust, full cleanup only:** when loss of compiled executables is explicitly approved, prefer `cargo clean --offline` from each owning project/workspace. Inspect `.cargo/config.toml`, `CARGO_TARGET_DIR`, and custom paths. Deduplicate shared/workspace targets; Cargo may clean outside the project, which must be included in approval. Do not clean active builds or stop them without permission. Report configuration errors rather than editing manifests or silently falling back to `rm`.
- **node_modules:** prioritize inactive named projects. Verify manifests and lockfiles, check for local patches or unavailable dependencies, and explain that deletion breaks local execution until reinstall. Preserve manifests/lockfiles. Workspace links and pnpm hardlinks can overstate reclaimed space.
- **Other outputs:** verify that they are generated and rebuildable. Preserve installed toolchains, environments needed by current work, and reference data.

### Rust cleanup while preserving compiled executables

Inventory these categories separately in verified, approved target trees:

- Profile `incremental` directories: compilation caches that can be regenerated.
- Regular `.rlib`, `.rmeta`, and `.o` files: dependency archives, compiler metadata, and linker inputs. Already linked executables do not need them, but future builds must regenerate them. Do not delete tracked or manually maintained artifacts.
- Retained files: executables, including hashed test/example binaries, dynamic libraries, debug symbols, and runtime resources. **Do not delete whole `target`, `deps`, or `build` trees** under this policy.

Use the platform reference for allocated-size commands and process inspection. Inspect arguments, working directories, and shared/custom targets, including editor-owned `cargo check`/Clippy processes. Recheck immediately before deletion; skip affected targets while pursuing unrelated approved ones. Do not terminate builds or editors without specific approval.

Record the deletion plan and retained-file manifests outside the targets. Include path, inode, size, modification time, and symlink target where relevant, or hashes when stronger verification is needed. Use NUL-delimited or structured manifests for arbitrary filenames. Do not follow symlinks out of approved roots. If candidates change after inventory, stop or skip and report them rather than broadening deletion. Afterward verify that retained executables and libraries are unchanged; report concurrent changes honestly.

## 3. Classify caches and prefer native cleanup

Check installed command help and configured paths before using version-sensitive flags. Every operation below requires approval for its specific scope and consequences.

- **uv:** `uv cache clean` removes downloads and cached script environments; future work may download/rebuild them. Follow the lock and timeout procedure below; never force removal while services use the cache.
- **prek:** `prek clean`; hook environments rebuild.
- **npm:** inspect `npm config get cache`, separating `_cacache` from `_npx`. `npm cache clean --force` uses an intentional npm-specific flag; it is not permission to remove project dependencies or npx environments too.
- **pnpm:** inspect `pnpm store path`, including older versioned stores. Prefer `pnpm store prune`; do not manually delete stores or use `--force`. Installed tools can depend on store links. Approved `node_modules` cleanup may make more entries pruneable afterward.
- **pip/Poetry:** distinguish download/repository caches from environments such as Poetry `virtualenvs`. Preserve environments unless explicitly approved.
- **Cargo registry:** distinguish download archives and sources from installed toolchains and executables. Registry cleanup needs separate approval and later downloads; preserving linked executables does not authorize removal of unrelated Cargo directories.
- **restic:** run `restic cache` first. Use `restic cache --cleanup` only for approved stale local entries; default age is 30 days. Keep recently used caches by default. Never use repository `forget`, `prune`, or deletion for local-cache cleanup. Do not clean during active restic operations or stop them without approval.
- **App updater and browser caches:** inspect specific cache leaves and the owning app first. Quit the owning app with approval before clearing Discord/VS Code cache subdirectories. Never remove entire app profiles/support directories. Playwright browser removal needs explicit approval and a native workflow checked against installed help; automation will need browser reinstallation.

### uv locks and partial cleanup

Resolve the cache with `uv cache dir`, then inspect its `.lock` with `lsof` and inspect each holder's command line. Distinguish no holders from a failed inspection or a missing lock file. Process names may be just `uv`; long-running `uv run`/`uvx` services can hold locks indefinitely.

A timeout is unfinished work, not success, but does not by itself prove a lock is held: deleting tens of thousands of files can also exceed a short timeout. Recheck holders, logs, and current usage. If no holder is present and the cache has shrunk, retry the same native cleanup with a longer bounded timeout. Report the first run as partial. After successful cleanup, an absent cache directory is normal; do not recreate it just to make `du` succeed.

Never use uv's `--force`, kill unrelated services, or manually delete contents to bypass a lock. Ask permission to stop each named service and recheck all holders afterward. Keep approved-to-keep services running and pursue other approved candidates.

### Closing apps and pending updates

Quitting apps or stopping updaters requires explicit approval. Request a graceful quit, wait a bounded time, then verify the app, helpers, and updater exited. Command success alone does not prove shutdown. Check for unsaved-work dialogs or pending updates if quitting stalls; never dismiss prompts or discard work automatically. Force-killing needs separate approval. Do not broadly terminate processes by name.

Updates may finish or clear staging during shutdown. Wait for activity to settle and remeasure before deleting. Do not remove live staging; report it as blocked while pursuing other approved inactive targets. Missing/already emptied staging is resolved, not bytes deleted by the cleanup command.

### Temporary folders are not automatically disposable

Agent scratchpads can contain recent results, staged sources, downloaded documents, and experiments. Radio/IQ/audio captures and decoded JSONL files remain research data in temporary directories. Preserve them unless the user approves named datasets. Check active users; age or no open file alone does not establish disposability. Permission to inspect temporary storage is not permission to delete its contents. Use the platform reference for temporary paths and restrictions.

## 4. Present candidates and obtain approval

Report measured size, purpose, rebuild cost, and risk. Separate rebuildable caches/stale downloads, optional artifacts whose removal disrupts workflows, and data to preserve or inspect further.

Diagnosis is not permission to delete. Obtain approval for named categories/projects; old approvals are not standing permission. Do not blindly clear app containers/support trees, package stores, models, research/geographic caches, VM storage, or synchronized documents. Do not empty Trash without approval. Explicit scoped instructions such as cleaning Cargo artifacts throughout a named code tree do not authorize unrelated cleanup.

## 5. Execute and verify

- Run only approved operations. Do not broaden scope if an operation fails or reclaims less than expected. Stop at the free-space goal unless a complete scoped cleanup was explicitly requested.
- Keep completed, partial, and privilege-/lock-blocked operations distinct. Leave the overall cleanup pending while an approved category is unresolved; suggesting a user-run command does not prove it ran.
- Remeasure with `df` and compare **actual available-space change**, not just nominal bytes removed. Record measurements around app shutdown separately from deletion. Shared storage, snapshots, compression, hardlinks, and concurrent activity affect the net result; uv archives may share storage with retained environments. Do not claim exact attribution when measurements cannot establish it.
- Report final free space, net change, what was cleaned, what was preserved, and any errors or coverage gaps. If the goal remains unmet, propose the next smallest safe step, not more unapproved deletion.
