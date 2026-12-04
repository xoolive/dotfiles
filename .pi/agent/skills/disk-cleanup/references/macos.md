# macOS disk cleanup

Read this with the shared preferences, approvals, and verification rules in `../SKILL.md`. Keep generic build/cache policies there; use this reference for macOS paths, commands, and application storage.

## Baseline and audit paths

Run `df -h /System/Volumes/Data` (or the relevant filesystem); use `df -k` for exact comparisons. Do not request sudo or bypass macOS privacy restrictions for an audit. Report inaccessible paths and file-provider errors as incomplete coverage.

For a general cleanup, separately inspect:

- `~/Library/Caches` and `~/.cache`.
- Build outputs under the user's chosen code directory using the shared artifact inventory.
- `~/.npm`, `~/Library/pnpm/store`, Cargo registry caches, and the configured uv cache.
- Verified cache leaves within `~/Library/Application Support`.
- `~/Library/Logs`, `~/.Trash`, and Homebrew temporary/download files.

For a Library-only request, inventory Library first and inspect `Library/Developer` where relevant; leave unrelated repositories alone.

## Library-first audit

When Library is large, start with a depth-one inventory of **all** its visible top-level directories, not only caches. This catches app VMs, wallpapers, developer support, cloud documents, and indexes.

Run the following under a bounded tool timeout, typically 60–120 seconds. Depth one does not bound traversal time:

```bash
audit_dir=$(mktemp -d "${TMPDIR:-/tmp}/library-audit.XXXXXX")
printf 'Audit reports: %s\n' "$audit_dir"
du -x -k -d 1 "$HOME/Library" \
  > "$audit_dir/library-kib.txt" 2> "$audit_dir/errors.txt"
du_status=$?
sort -nr "$audit_dir/library-kib.txt" | head -35
printf 'du exit status: %s\n' "$du_status"
printf 'Coverage error lines: '; wc -l < "$audit_dir/errors.txt"
head -20 "$audit_dir/errors.txt"
```

Inspect saved partial results after a timeout; do not restart an unbounded recursive scan. Refine the largest directories with separate `du -x -k -d 1` scans, then depth two only where needed. APFS clones, sparse VM images, and inaccessible/cloud-managed paths can make totals differ from reclaimable space. Explain differences from Finder/storage settings using measurement time, GB/GiB, allocated/logical size, and coverage; do not invent an exact reconciliation.

Identify the actual leaf consuming space before proposing cleanup:

- **Application Support:** distinguish `Cache`, `Code Cache`, `GPUCache`, and confirmed updater downloads from profiles, databases, extensions, local history, app runtimes, and virtual disks. Electron `WebStorage`, `Service Worker`, `IndexedDB`, and `Local Storage` may hold persistent/offline state. Compare old app versions with the running executable/updater before calling them stale.
- **App VM bundles:** Claude's `vm_bundles/claudevm.bundle`, for example, can dominate its support directory. Measure allocated size and identify the owning feature. Bundles/versioned runtimes can contain installed components, guest state, or user work. Prefer a documented uninstall/reset/storage workflow after explicit approval for affected features/data; never manually remove a live VM image.
- **Wallpaper assets:** inspect `Application Support/com.apple.wallpaper` and related containers when large, but preserve downloaded aerial wallpapers under the shared preference. Size does not override it.
- **Developer/Xcode:** distinguish `DerivedData`, `iOS DeviceSupport`, `Archives`, and `UserData`. DerivedData can contain compiled apps and dSYMs, covered by executable preservation. DeviceSupport is device/OS-specific debugging support, not an iPhone backup: identify versions/current needs and explain redownload or re-extraction/debugging impact before removal. Preserve Archives, signing material, and UserData by default.
- **Developer/CoreSimulator:** distinguish device data from runtimes. `xcrun simctl list devices` and `xcrun simctl list runtimes` can start developer services; use only when needed. Prefer Xcode storage management or verified `simctl` commands after checking help. Deleting a simulator loses its apps/data; unavailable devices do not authorize `delete unavailable`.
- **Containers / Group Containers / Daemon Containers:** map the owner, then inspect specific `Data/Library/Caches` or other verified leaves. Preserve chat stores, attachments, databases, shared app state, and unknown UUID-owned containers. Never remove an entire container based on name or age.
- **Mobile Documents / CloudStorage:** synchronized user documents, not caches. Deletion can propagate to iCloud, Dropbox, OneDrive, or other devices. For local space only, propose the provider's **Remove Download / online-only** action, with approval and upload/sync checks. Avoid reading/downloading contents during inventory. `Resource deadlock avoided` indicates incomplete coverage; do not force hydration or repair providers automatically.
- **Mail / Messages / MobileSync / Notes:** preserve messages, attachments, and device backups. Manage retention or named backups through the owning application with explicit approval.
- **Metadata/CoreSpotlight, Biome, and other system-managed stores:** report as indexes/state. Do not manually delete them, kill indexing services, or trigger reindexing as routine cleanup: they can regrow and cause substantial I/O. Investigate abnormal growth separately.

Report large preserved consumers separately from actionable candidates. Do not describe the entire Library total as reclaimable.

## macOS build inventory details

For the shared Rust-intermediate workflow, BSD `stat` uses:

```bash
find "$project/target" -type f \
  \( -name '*.rlib' -o -name '*.rmeta' -o -name '*.o' \) \
  -exec stat -f '%b %z %N' {} +
```

`%b` is allocated 512-byte blocks; `%z` is logical bytes. APFS sharing and hardlinks mean neither sum guarantees recovered space. Use structured or NUL-delimited manifests for deletion/retention verification, not whitespace-parsed filenames. Exclude Finder `.DS_Store` metadata from retained-build comparisons; otherwise follow the shared executable/library preservation rules.

## Homebrew and updater downloads

Inspect Homebrew installers/bottle archives separately from installed tools. Check `brew cleanup --help` and preview `brew cleanup -n --prune=all` before proposing native cleanup. Review old installed versions as a separate deletion scope. If a shell wrapper stalls, try the resolved absolute `brew` executable with a bounded timeout. A timeout does not mean the cache is empty. Approval to delete downloads does not cover installed formulae/casks or incidental backup directories.

Possible updater cache locations to inspect, not automatic deletion targets:

- `~/Library/Caches/com.openai.codex`
- `~/Library/Caches/com.tencent.xinWeChat` — distinguish updater files from chat storage.
- `~/Library/Caches/com.microsoft.VSCode.ShipIt`
- `~/Library/Caches/Mozilla/updates`

Do not infer that every file is expendable from its app bundle identifier. Follow the shared graceful-quit and pending-update rules; AppleScript returning successfully does not prove that the app, helpers, or updater exited.

## Temporary paths

`/tmp` normally points to `/private/tmp`. Audit with bounded scans and inspect large regular files by size/time, without treating temporary location as deletion approval. Never blanket-delete `/tmp`, `/private/tmp`, or `/private/var/folders`. Follow the shared rules for scratchpads, experiments, captures, active users, and inaccessible paths.
