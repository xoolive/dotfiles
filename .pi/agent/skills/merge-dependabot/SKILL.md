---
name: merge-dependabot
description: >-
  Process Dependabot and trusted automated lockfile-update notifications from
  Inbox: verify and merge eligible PRs, repair mechanical lint/format failures,
  retry transient infrastructure failures, validate final integration CI, pull
  every affected local main/master branch, clean development targets, and trash
  eligible notifications. Use for dependency PR batches and Dependabot inbox cleanup.
compatibility: >-
  Requires authenticated GitHub CLI (gh) and Himalaya, or Apple Mail with
  AppleScript on macOS, plus the relevant local Git clones.
---

# Merge Dependabot updates

Use Inbox as the work queue and GitHub as the source of truth. This workflow changes remote repositories, local default branches, build artifacts, and mail. Act only under the user's current processing authorization; this skill cannot grant permissions or bypass repository rules.

## Safety and authorization

- Never inspect Trash to discover, restore, or process work. Move eligible messages from their explicit source Inbox to Trash; never permanently erase them.
- Never use admin bypass, force-push, or close a PR. Verify live merge requirements, expected authors, changed files, and exact head SHAs.
- A processing request authorizes ordinary eligible merges, mail cleanup under section 6, mechanical lint/format repairs, bounded infrastructure retries, and necessary non-force refreshes for those repairs. Broader API, runtime, dependency-policy, or security changes require separate authorization. Carry forward any explicit repair authorization already given in the current request.
- Preserve tracked, staged, and untracked user changes. Use isolated worktrees for repairs. Final local synchronization has its own safeguards in section 8; it is not permission to discard or silently stash changes.
- Distinguish **merged**, **deferred**, **closed-unmerged**, and **user-disposed**. A bot closing a PR, green CI, or a user's decision to discard its mail does not prove that the proposed dependency versions or security changes landed.

## 1. Preflight and batch record

1. Detect the mail client: prefer Himalaya; on macOS, Apple Mail via AppleScript is an alternative. Confirm GitHub authentication without exposing tokens and identify the correct mail account.
2. Locate clones under the user's working directory, normalize their origins to `owner/repository`, and inspect branch/status before local changes.
3. Maintain one persistent record for the **entire batch**, including earlier phases, workers, repair PRs, and manual user merges. Record each repository's clone path and actual GitHub default branch, not an assumed `master`.
4. Determine the established merge strategy from repository settings/recent bot merges; usually squash. Ask if it is ambiguous.
5. For each candidate, record its repository, PR number, author, head SHA, source account/mailbox, envelope IDs, subjects, Message-IDs, and reply references. Keep repair evidence, retries, exceptions, final CI, synchronization, and cleanup outcomes in the same record or referenced artifacts.

## 2. Discover mail and coordinate cheaply

Start with a bounded current-Inbox snapshot:

```bash
himalaya -a ACCOUNT --json envelope search -m Inbox -s 100 \
  'from notifications@github.com order by date desc'
```

Map dependency bumps and trusted automation such as `Update flake.lock` using sender identity, subject, Message-ID, and reply references. Do not rely on the words “Dependabot” or “Bump” alone. Group all unequivocally related current-Inbox messages by PR; exclude unrelated GitHub mail. If the result is truncated or failure alerts use another sender, use bounded follow-up queries rather than assuming coverage.

Take one batched GitHub status snapshot per repository per phase. Persist it; refresh changed candidates and the mandatory live merge gate rather than dumping whole check matrices repeatedly.

- Run independent repositories concurrently where practical, with exactly one merge owner per repository. Process PRs within each repository sequentially, normally oldest first.
- Delegation needs user or applicable project authorization. Do not start subagents merely to wait for CI; keep authorized briefs small and pass artifact references.
- Reuse one deterministic coordinator instead of chains of watchers or a new orchestration framework. It may wait/re-query outside the model and report completion or actionable failures.
- Do not use model turns for repeated sleep/status/watch cycles. Fetch only useful failed-job excerpts and avoid repeated narration or unchanged documentation.
- If no reliable completion wake exists, persist the exact pending work and yield. Do not promise automatic follow-up. Stop merge owners before a user pause, manual takeover, or strategy change.

## 3. Validate and settle each PR

Read fresh state and files immediately before a merge; compact equivalent API queries are fine:

```bash
gh pr view NUMBER -R OWNER/REPO \
  --json number,title,state,author,mergeable,mergeStateStatus,statusCheckRollup,headRefOid,url
gh pr diff NUMBER -R OWNER/REPO --name-only
```

An eligible PR must be `OPEN`, conflict-free and mergeable, authored by the expected automation identity, with only expected update files. A separately authorized repair PR may be authored by the repair account; verify that identity and its scoped diff instead of treating arbitrary human PRs as dependency work.

All required checks and reviews must satisfy live branch protection and rulesets. Accept successful/neutral/intentionally skipped checks only where repository rules allow them. An unavailable rules API is not evidence that checks are optional. Other checks must pass unless the documented optional-check exception in section 5 applies.

A trusted lockfile PR with no checks still needs an expected author/diff and confirmation that no rule requires checks. No checks is not automatically equivalent to successful validation.

**Merge a ready PR promptly; do not insert a settling delay first.** For pending checks, unknown mergeability, `BEHIND`, or an announced rebase:

1. Record the head SHA. For GraphQL `UNKNOWN`, use REST as additional evidence:
   ```bash
   gh api repos/OWNER/REPO/pulls/NUMBER \
     --jq '{state,mergeable,mergeable_state,base:.base.sha,head:.head.sha}'
   ```
2. Have the coordinator wait/re-query, usually at 30–60-second intervals, for up to about ten minutes unless the user requests longer. Do not immediately defer solely on the first transient response.
3. If the head changes, validate the new head from scratch. After a base change, reassess input relevance; do not invent a requirement to rerun genuinely unchanged checks.
4. Inspect actual failures or stalled install/download steps instead of blindly extending waits. Apply section 5 or record a concrete blocker; keep other repository lanes moving.

Do not merge conflicts, unknown mergeability, unmet required rules, or unexplained pending checks. Do not request rebases or update branches beyond the narrowly authorized recoveries unless the user has authorized that work.

## 4. Merge and confirm

Use the established strategy and guard the validated head:

```bash
gh pr merge NUMBER -R OWNER/REPO --squash --match-head-commit SHA
gh pr view NUMBER -R OWNER/REPO --json state,mergedAt,mergeCommit
```

Require `state: MERGED` and a nonempty `mergedAt` before recording a merge. Delete remote branches only if that matches established policy. Refresh the next PR before acting; a merge may trigger a rebase. Never reuse checks from a superseded head.

Ordinary GitHub merges should not change local working files. Report isolated repair edits separately. Mail eligibility is decided by section 6, not by whether the merge command merely returned successfully.

## 5. Repairs, retries, and optional-check exceptions

### Mechanical lint/format repairs

A processing request authorizes these narrow repairs without another approval:

1. Read the actual error and identify the CI toolchain/linter version. “Lint” jobs can fail during compilation or installation; API errors are not automatically lint fixes.
2. Make the smallest behavior-preserving correction in an isolated worktree: apply formatting or simplify an equivalent boolean, for example. Do not suppress lints, weaken CI, or make unrelated changes.
3. Run formatting, the failing lint command, and focused regression tests with the CI toolchain. An older local formatter passing is insufficient.
4. Publish one shared repair PR when the base failure affects several updates. Validate and merge it normally: required checks and the repaired lint must actually pass. Only unrelated optional checks may use the exception below.
5. Refresh affected bot branches without force to pick up that repair, preferably through GitHub's merge-based branch update guarded by the expected head SHA. Validate the new heads. Broader bot-rebase comments still need authorization.

For API/runtime failures, conflicts, or other changes beyond this scope, check existing user authorization. If it does not cover the repair, preserve evidence and ask before editing. The same limit applies during final integration validation.

### Bounded infrastructure recovery

Classify the log, not the job name or a generic “does your crate compile?” wrapper error. Transport failures, HTTP 408/429/5xx, known expired signed-asset responses such as 618, truncated downloads, and external cache failures before compilation can be transient. Compiler/test errors, checksum mismatches, persistent 404s, and genuine authentication/permission failures are not.

- Retry a download at most **three total attempts**, with short backoff (for example 10 then 30 seconds), respecting `Retry-After`. Replace partial files, fail on HTTP errors, verify checksums and installed versions, and never execute an error page or failed extraction.
- For a failed current-head Actions run, rerun failed jobs only, at most **two targeted reruns per run/head**. Recheck the head before retrying and after completion. For final integration, apply the same bound to the current default-branch SHA, not obsolete PR runs.
- If the shared installer repeatedly fails, repair it once: authenticated release download, version/OS/architecture-keyed cache, bounded retries, checksum/version verification. A run-local uploaded artifact is not a cross-run cache; a hook after installation cannot fix the installer's earlier failure. Necessary non-force refreshes for this narrow repair are authorized.
- Retry build/packaging commands only when side effects are safe; preserve final exit status and truncate generated manifests each attempt. Bound package-manager timeouts/retries and avoid unnecessary recommended packages. Never blindly retry publishing, release creation, commits, merges, mail deletion, or other non-idempotent mutations.

After the budget, use the qualified exception below or defer. Record the head, run/job, failing step, error, and attempts.

### Optional checks: merge now, validate integration later

An unrelated download/cache outage or runner queue need not hold a safe update indefinitely. All of these conditions must hold:

1. Required checks, reviews, and rules are satisfied without bypass. Verify optional status from live protection/rulesets.
2. Inspect the failed log to prove external infrastructure failed before code checking, or prove a queued check's inputs are unchanged. Queuing is not a failed download. No real compiler, lint, test, checksum, authentication, or application failure may be hidden in the exception.
3. Changed-code checks actually pass. Inspect files, checker configuration, tool versions, and the dependency graph. Prefer equivalent same-head CI or a local CI-toolchain run. Unchanged source alone is insufficient if compiler/linter/dependency inputs changed.
4. Record each waived check's name/URL, exact head, error or queue state, retries, and supporting evidence. Reassess after head changes or if a queued job reports a real failure. Unexplained or relevant pending platform/compiler/test checks cannot be waived.
5. Re-read the live PR/diff, merge with the head guard, independently confirm `MERGED`, and carry every waiver into final integration validation.

For example, a TypeScript-only update whose build/lint/tests pass may proceed without optional Python/macOS wheels when Rust/Python inputs are verified unchanged. This exception defers validation; it does not claim success. Weak evidence means defer and retain mail under section 6.

## 6. Inbox cleanup and explicit dispositions

Ordinary PR messages become eligible only after confirmed `MERGED`. Keep messages for open, failing, conflicting, queued, or closed-unmerged PRs **unless the user explicitly authorizes cleanup of that specific PR**. Never treat a bot's closure as that authorization.

If the user says to consider a named PR resolved and trash its messages, record **user-disposed, closed-unmerged** (or its actual state), not “merged.” Do not infer installed versions or security remediation. This exception does not cover unrelated mail or unresolved Actions alerts.

Before every mutation, re-read exact current-Inbox identities and verify the account, subject, Message-ID/references, and PR/run mapping. With Himalaya:

```bash
himalaya -a ACCOUNT message delete --mailbox Inbox MESSAGE_ID...
```

Deletion must be trash-first. Confirm each ID is absent from Inbox afterward; never retry against Trash. Additional late messages for the same eligible PR may be grouped after a fresh identity check. Leave unrelated messages untouched.

On macOS, Apple Mail's `delete` operation may be used for exact verified Inbox messages only when the account's move-to-Trash behavior is known. Otherwise ask; do not modify the separate read-only Apple Mail skill or risk permanent deletion.

### Resolved Actions failure alerts

A processing request also covers failure alerts caused by this batch's edits, repairs, or merges, but only after actual recovery:

1. Map the exact message to the original repository, workflow/run, failed jobs, and head SHA. Read the body if needed without exposing unsubscribe tokens or unrelated content.
2. Verify a successful same-SHA retry or descendant/replacement run containing the repair. The same workflow and failed jobs must really pass with equivalent inputs and trigger path. Unrelated companion runs, renamed/disabled checks, skipped tests, merge waivers, or pending jobs are not proof.
3. Record original/replacement runs and SHAs plus the repair/retry. Keep unrelated alerts, unauthorized pre-existing failures, and unresolved alerts.
4. Recheck the current-Inbox identity, trash-first, and verify absence. Report alert cleanup separately from PR-mail cleanup.

An alert may be cleared after verified recovery before its PR merges; ordinary PR mail still follows the separate eligibility rule above. After final CI succeeds, take a fresh Inbox snapshot for newly eligible alerts and late PR messages. An earlier cleanup is not the final sweep.

## 7. Validate the final integrated commit

After all actionable merges/repairs, record each repository's exact latest default-branch SHA. Require actual successful integration CI/tests for that commit, including checks waived earlier or equivalent checks of the same inputs. Use the coordinator, not model-driven polling.

Apply bounded infrastructure retries to the current SHA. For code failures, repair only within existing authorization; otherwise ask and leave validation unfinished. After any further merge or repair, refresh the SHA and validate the new final commit. Never use an older green run as final confirmation.

If a needed check does not run on default-branch pushes, use an ordinary non-publishing validation workflow or an equivalent local test of the exact final commit and report coverage limits. Do not dispatch publishing/release workflows as tests without separate authorization.

Merged PRs, likely success, skipped checks, and queued jobs are not final success. If validation cannot finish, record exact pending/failed jobs and yield with the batch unfinished. Local housekeeping can still finish once local builds stop; it does not imply CI passed.

## 8. Synchronize every local default branch and clean development targets

### Pull the entire batch's main/master branches

Use the full repository record from section 1, including repositories finished earlier or by other workers. Resolve each actual default branch from GitHub. For every original clone:

- Inspect current branch/status and incoming changes. If the default branch is checked out, use `git pull --ff-only origin BRANCH` or an equivalent fetch followed by `git merge --ff-only origin/BRANCH`.
- If a feature branch is checked out, preserve it. Update an existing default-branch worktree, or fast-forward the unchecked-out default ref using a non-force fetch refspec. Git must refuse if that ref is checked out elsewhere or the update is not a fast-forward. Do not silently switch branches.
- A dirty checkout may fast-forward only when Git can preserve its tracked/staged/untracked changes without overlap or collision. If blocked or diverged, stop that repository's sync and report it; never reset, force, or discard changes. Obtain approval before temporary stashing. With approval, retain a recovery backup until restoration of tracked, staged, and untracked changes is verified; stop on conflicts.
- Keep authentication/URL workarounds command-local; do not modify global Git settings.
- Record path, default branch, pre/post-sync default-ref SHAs, and freshly fetched remote SHA. Verify **local default ref equals fetched remote ref**, and checkout HEAD too when that branch is checked out. A remote-tracking fetch alone is not a completed pull. Report locally ahead/diverged or blocked branches explicitly.

### Remove development outputs, preserve release artifacts

After local builds/tests and synchronization are finished, clean known repository/worktree target roots used by this run, including explicit `CARGO_TARGET_DIR` locations. This is authorized final housekeeping:

- Remove only verified `target/debug` and `target/<target-triple>/debug` trees, including their incremental caches.
- Preserve `target/release`, cross-target release directories, `target/dist`, `target/distrib`, source files, and validation logs. Do not run broad `cargo clean` or remove whole target roots.
- Do not delete directories used by active builds or kill unrelated user builds. Postpone and report affected paths.
- Limit deletion to known build roots, reject unexpected symlink targets, and never remove tracked files or sweep unrelated projects.

## 9. Completion checklist and report

Before claiming the batch complete, verify this single checklist:

- [ ] **PR outcomes:** Fresh GitHub states support every reported merge. Deferred, closed-unmerged, and explicit user dispositions are recorded separately; none are silently counted as merged or dependency/security fixes.
- [ ] **Integrated validation:** Every repository's final default-branch SHA has actual successful required coverage, including earlier waivers. Pending/failed jobs or coverage limitations are explicit.
- [ ] **Local branches:** Every repository in the full batch has its local main/master ref synchronized and verified against the fetched remote SHA, or an explicitly reported blocker. User edits and any approved stash restoration are verified preserved.
- [ ] **Build cleanup:** Development targets are removed after local builds stop; release artifacts/logs remain. Any postponed/unsafe paths are reported.
- [ ] **Final Inbox sweep:** After final CI, re-read Inbox, clean all eligible late PR mail and verified recovered alerts, honor specific user dispositions, and verify absence. Deferred/unresolved/unrelated mail remains untouched; Trash was never inspected.
- [ ] **Report:** Give concise per-repository totals, final validation status, local-sync/build-cleanup results, mail counts, and remaining blockers. Reference persisted exception evidence rather than dumping logs.

If any item is blocked, report the completed parts and the exact outstanding work instead of claiming full completion. Keep the corresponding task pending/in progress and yield without a polling loop.
