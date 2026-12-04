# Linux disk cleanup

Read this with the shared preferences, approvals, and workflows in `../SKILL.md`. Keep generic Rust/cache/lock and verification policies there; use this reference for Linux paths and command details.

## Baseline and audit paths

Start with `uname -s`, `df -k "$HOME"`, and `findmnt -no FSTYPE --target "$HOME"`. For bounded separate scans, inspect:

- `~/.cache`, with GNU `du -x -k --max-depth=1`.
- Build outputs under the user's chosen code directory, using the shared NUL-delimited inventory. Include custom Cargo target directories outside repositories when relevant.
- `~/.npm`, the configured pnpm store, Cargo registry caches, and the actual uv cache.
- `/var/cache/pacman/pkg` on Arch-based systems; do not assume pacman exists on other distributions.
- `~/.local/share/Trash`, journal storage, and container storage for inventory only. Their presence does not authorize removal of Trash or persistent container data.

Capture statuses and errors under the shared audit rules. Inaccessible root-owned download directories are a coverage limitation, not empty directories; do not request sudo just to finish an audit.

On Btrfs, shared extents, snapshots, and compression can make file sizes differ from the eventual free-space gain. Use the shared before/after `df` measurement rather than adding nominal artifact totals.

## Arch/CachyOS package archives

Check installed help and preview a conservative policy:

```bash
paccache --help
paccache -d -k 2
```

This keeps the two newest cached versions of each package without uninstalling software. Explain that old archives support offline reinstalls or downgrades, then obtain approval for the specific retention policy. Candidate counts/sizes are estimates, not measured filesystem gains.

Before removal, inspect `/var/lib/pacman/db.lck` and check for package transactions. `pgrep` takes **one regular-expression argument**:

```bash
pgrep -a -x 'pacman|yay|paru|makepkg'
```

Several bare process-name arguments cause an error, not proof that no manager is running. Do not clean during a package transaction.

After approval, use the native operation with the same retention. If needed, `sudo -n paccache -r -k 2` may use an existing authorization, but must not trigger an unattended password prompt. If a password is required, ask the user to run `sudo paccache -r -k 2` in their terminal. Do not change sudoers, delete root-owned archives manually, or mark the operation complete just because it was suggested. Recheck the preview and disk usage after confirmation.

AUR-helper caches such as `~/.cache/yay` can contain sources, local PKGBUILD edits, and built packages. Inspect their owners and current activity; a directory name is not permission to remove it. Do not substitute blanket cache purges or orphan-package uninstalls for the approved archive cleanup.

## Linux build inventory details

Apply the shared Rust-intermediate workflow to exact approved targets, including CI caches outside the source tree. Do not treat unrelated experiment data beside those targets as disposable.

GNU `stat` inventory, without following symlinks:

```bash
find "$target" -type f \( -name '*.rlib' -o -name '*.rmeta' -o -name '*.o' \) \
  -exec stat -c '%b %B %s %i %Y %n' {} +
```

`%b` is allocated blocks and `%B` is bytes per block; `%s` is logical size, `%i` inode, and `%Y` modification time. Use structured or NUL-delimited manifests for arbitrary filenames. Nominal sizes are not guaranteed reclaimed space.

Inspect owned processes' `/proc/PID/cwd`, command lines, and custom target configuration when mapping active `cargo`/`rustc` processes to affected workspaces. Follow the shared rules for skipping active targets, preserving executables/libraries, and verifying retained manifests. Do not use macOS `stat -f` formatting on Linux.

## Linux cache and temporary paths

Use the common native cleanup and lock procedures for uv, npm, pnpm, Cargo, and restic; resolve configured paths instead of assuming their locations. Never transfer npm's intentional `--force` flag to uv.

Data under `~/.cache` can be research results or backups; recent restic caches normally stay. Temporary paths may be disk-backed or tmpfs: inspect the relevant mount before attributing their usage to the home filesystem. Do not blanket-delete temporary directories, change permissions, or stop services to bypass a lock. Apply the shared approval and partial-cleanup reporting rules.
