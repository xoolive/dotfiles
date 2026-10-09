---
name: merge-dependabot
description: >-
  Process GitHub dependency-update notifications from email: match Inbox messages
  to cloned repositories and pull requests, merge safe Dependabot or trusted
  automated lockfile-update PRs, wait for rebases and checks between merges,
  defer failures or conflicts, and move email to Trash only after GitHub confirms
  the PR was merged. Use for Dependabot inbox cleanup, dependency PR batches, or
  automated flake.lock update emails.
compatibility: >-
  Requires GitHub CLI (`gh`) plus Himalaya, or Apple Mail with AppleScript on
  macOS. GitHub and mail accounts must already be authenticated.
---

# Merge Dependabot updates

Use the current Inbox as the work queue and GitHub as the source of truth. Never inspect Trash to discover, restore, or process work: messages already in Trash are out of scope. Process different repositories concurrently, but process PRs within one repository sequentially because each merge can make the remaining branches stale or trigger a Dependabot rebase.

This workflow performs external mutations. Inspect freely, but merge PRs and trash mail only when the user's current request authorizes processing. Never treat CI, a bot, or this skill as authority to bypass repository rules.

## Invariants

- Never merge based on an email alone. Re-read the live PR immediately before merging.
- Never merge a PR with failed or pending required checks, conflicts, an unexpected author, or unexpected file changes.
- Never use admin bypass, force-push, close a PR, post a rebase comment, rerun CI, or edit code unless the user separately authorizes it.
- Never trash mail for an open, failed, conflicting, closed-unmerged, or merely queued PR.
- Confirm `state: MERGED` on GitHub before moving any corresponding message to Trash.
- Move mail to Trash; do not permanently erase it.
- Preserve dirty and untracked local files. Ordinary merges should happen through `gh` and should not alter local checkouts.
- Keep blocked PRs and all their related Inbox messages for the final/deferred queue; never retrieve related messages from Trash.
- Discover and map candidates only from the current Inbox. A message in Trash is not a candidate, even if its PR is open or its status later changes.
- Treat pending checks, `UNKNOWN`/`UNSTABLE` mergeability, `BEHIND`, and an announced or expected automatic rebase as transient. Wait and poll rather than immediately deferring. Do not make a merge/defer decision from the first `UNKNOWN`, `UNSTABLE`, `BEHIND`, or waiting-for-rebase response.

## 1. Preflight

1. Detect the platform and available mail client:
   - Prefer `himalaya` when installed.
   - On macOS, Apple Mail via `osascript` is an alternative.
2. Confirm GitHub authentication with `gh auth status` without exposing tokens.
3. Discover configured Himalaya accounts with `himalaya --json account list`, or identify the relevant Apple Mail account.
4. Locate cloned Git repositories under the user's stated working directory and normalize each `origin` URL to `owner/repository`.
5. Inspect local status before any later repair work. Do not clean, reset, switch, or update a dirty checkout.
6. Determine the repository's established merge method. Prefer the method used for recent merged bot PRs; for this workflow that is usually squash. If history and repository settings do not make the method clear, ask the user.

## 2. Discover and map mail

Dependabot notifications usually come from `notifications@github.com`, but the visible sender name may be `dependabot[bot]`. Automated Nix updates may instead be from `github-actions[bot]` with a subject such as `Update flake.lock`.

With Himalaya, start with a bounded Inbox query and JSON output:

```bash
himalaya -a ACCOUNT --json envelope search -m Inbox -s 100 \
  'from notifications@github.com order by date desc'
```

Identify dependency-update candidates using all available evidence:

- sender name is `dependabot[bot]`, or a known repository automation bot;
- subject describes a dependency bump or lockfile update;
- `Message-ID` contains `owner/repository/pull/NUMBER@github.com`;
- reply messages have `in-reply-to` values tied to the same PR.

Do not rely only on the word “Dependabot” or “Bump” in the subject. `Update flake.lock` is a valid candidate even though it may be authored by GitHub Actions.

For every candidate, record:

- mail account and source mailbox;
- envelope/message identifier;
- subject and sender;
- `Message-ID` and `in-reply-to` values;
- repository slug and PR number;
- local clone path, if present.

Treat all current Inbox notifications unequivocally tied to one PR as a group. Do not search Trash or use Trash contents to enlarge a group. Do not touch unrelated GitHub mail or other messages returned by a broad search.

## 3. Build repository lanes

Group candidates by repository.

- Repositories are independent lanes and should run concurrently when tooling permits. The user's established preference for this workflow is parallel processing across projects.
- Within each lane, sort PRs from oldest/lowest number to newest/highest number and handle one at a time.
- Assign exactly one merge owner per repository. Never let parallel workers merge PRs in the same repository.
- Give each lane only its own PR numbers and mail identifiers.

If delegated lanes are unavailable, preserve the same structure manually: interleave repositories if useful, but never have two in-flight merge decisions for one repository.

## 4. Validate each PR immediately before merging

Query fresh state rather than reusing an earlier result:

```bash
gh pr view NUMBER -R OWNER/REPO \
  --json number,title,state,author,mergeable,mergeStateStatus,statusCheckRollup,headRefOid,url

gh pr diff NUMBER -R OWNER/REPO --name-only
```

When GraphQL reports transient `UNKNOWN`, use the REST view as additional evidence:

```bash
gh api repos/OWNER/REPO/pulls/NUMBER \
  --jq '{state,mergeable,mergeable_state,base:.base.sha,head:.head.sha}'
```

A PR is eligible only when all applicable conditions hold:

1. It is still `OPEN`.
2. The author is the expected automation identity, normally `app/dependabot` or an explicitly trusted repository automation app.
3. GitHub reports it mergeable with no conflict.
4. Required checks are complete and successful. Accept `SUCCESS`, `NEUTRAL`, and intentionally `SKIPPED`; reject failure, cancellation, timeout, action-required, startup failure, or pending checks.
5. The diff contains only files expected for that update, such as dependency manifests, lockfiles, or a clearly related workflow file.
6. Repository rules allow the merge without bypass.

A trusted `Update flake.lock` PR may have no checks. In that case, inspect the changed-file list, confirm the PR changes only `flake.lock` or other expected Nix lock material, and verify no branch rule requires checks. No checks is not automatically equivalent to passing checks.

Treat `UNKNOWN`, `UNSTABLE`, `BEHIND`, pending checks, and a waiting-for-rebase state after another merge as transient. For each PR in a repository lane, use this loop:

1. Record the current `headRefOid`.
2. Wait a reasonable interval, normally 30–60 seconds.
3. Re-query the live PR, its exact head SHA, mergeability, merge state, checks, and changed-file list.
4. If the head changed because of an automatic rebase, restart validation for the new head and continue waiting for its checks; never merge using status from the old head.
5. Repeat until the PR is `OPEN`, `MERGEABLE`, `CLEAN`, has no pending checks, and every applicable check is successful/neutral/intentionally skipped.

Allow up to about ten minutes for this settling process unless the user explicitly asks to keep waiting longer. Do not rebase, comment, rerun checks, or otherwise repair it. If the user asks to keep waiting, continue the same polling loop rather than deferring merely because the normal interval elapsed. Defer only after the requested wait ends or after a definitive failure/conflict/closed state, retaining the PR's current Inbox messages.

Do not attempt a code fix during the clean-merge pass. Record failures and conflicts for the end.

## 5. Merge and re-evaluate

Use the established merge strategy, normally:

```bash
gh pr merge NUMBER -R OWNER/REPO --squash
```

Do not add `--admin`. Delete the remote branch only when that matches the repository's established policy.

After the command returns, verify the outcome independently:

```bash
gh pr view NUMBER -R OWNER/REPO \
  --json state,mergedAt,mergeCommit
```

Proceed with mail cleanup only when `state` is exactly `MERGED` and `mergedAt` is present.

After each confirmed merge:

1. refresh the next PR in the same repository;
2. enter the polling loop above before deciding whether it is mergeable, because the merge may trigger an automatic rebase;
3. ignore all status and checks captured before the previous merge or before the latest head SHA changed;
4. rescan the current Inbox when necessary because a rebase can generate another notification, but never inspect Trash.

## 6. Move corresponding mail to Trash

### Himalaya

Before mutation, re-read the Inbox envelope and verify its repository and PR number from the subject or `Message-ID`. Then use the source mailbox explicitly:

```bash
himalaya -a ACCOUNT message delete --mailbox Inbox MESSAGE_ID
```

Himalaya's delete command is trash-first. Specifying `Inbox` is important: retrying the same command must not permanently delete a message already moved to Trash.

Afterward, confirm the message is absent from Inbox. For a merged PR, repeat this only for additional messages that are still in the current Inbox and unequivocally tied to the same PR. Do not inspect Trash, use Trash message identifiers, or act on messages merely adjacent in the listing.

### Apple Mail on macOS

Locate messages by exact GitHub `Message-ID`, verify the subject and account, and use Mail's `delete` operation, which should move an Inbox message to that account's Trash under normal Mail settings. Confirm the message is absent from Inbox afterward.

If the account's delete behavior cannot be verified as move-to-Trash, stop and ask rather than risk permanent deletion. Do not modify the separate read-only Apple Mail skill to work around this safeguard.

## 7. Deferred queue

For every unmerged PR, retain its email and report the precise reason:

- failing check names;
- pending checks that did not settle;
- `CONFLICTING` / `DIRTY` merge state;
- unexpected files or author;
- missing permissions or authentication;
- ambiguous merge strategy;
- mail-to-PR mapping uncertainty.

Only investigate or repair deferred PRs after the clean merge lanes finish and the user authorizes code changes. Use an isolated branch or worktree for repairs when the local checkout is dirty.

## 8. Final verification and report

Re-query GitHub and the Inbox rather than relying only on worker reports. Do not query Trash during discovery or final verification. Confirm:

- every reported merge is actually `MERGED`;
- every merged PR's mapped current-Inbox messages were moved to Trash;
- every deferred PR remains unmerged and its current Inbox messages remain in Inbox;
- no unrelated Inbox mail moved;
- no local repository files changed during ordinary merging.

Report concise per-repository totals and a deferred list. Include, for each exception, the PR URL or number, final state, reason, and email disposition.
