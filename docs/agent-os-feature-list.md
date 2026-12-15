# AgentOS feature list

Written 2026-12-15 from `docs/agent_os_in_2026.md`, checked against the code on branch `feature/reference-storyboard-flow` and the live job store in `~/.agentos-ui`.

**Verified** means I read the code or counted the data. **Inferred** means I believe it but did not run it.

Left out on purpose, because others are building them now: new/existing choice and project kind at workspace creation, the tech stack library, references and storyboards before building, website build modes.

## What the job store says

Counted on 2026-12-15 from `~/.agentos-ui/jobs/*.json` (verified):

- 242 jobs: 123 completed, 87 failed, 28 cancelled, 3 rejected, 1 awaiting review.
- Most common failure reasons: 13 interrupted by a server stop, 22 hit a plan limit (Claude credit or session limit, Grok free limit), 10 failed `npm run build`, 8 made no file changes.
- 44 worktrees sit in `~/.agentos-ui/worktrees` (26 GB by `du`, which overcounts APFS clones). 43 of them belong to finished jobs: 27 failed, 8 cancelled, 7 completed, 1 rejected. The disk has 4.9 GB free.
- Workers used: Claude Code 138, Codex 62, others small. Gemini and Cursor have no jobs.

## 1. The pattern table, corrected

| # | Pattern | What AgentOS really has (evidence) | Real gap |
|---|---|---|---|
| 1 | One isolated copy per task | Yes, done well. Every repo job gets a worktree (`server/workers/worktree.ts`), with dependencies cloned in (`worktree-deps.ts`), clash holds (`hold.ts`, `overlap.ts`). | Clean-up. `removeWorktree` runs only on some review paths (`review.ts`, `website-rebuild/workers.ts`). Failed and cancelled jobs keep theirs forever. Nothing in `server/cleanup/` touches worktrees. |
| 2 | Controller separate from the worker | Partly. Motion and Animate run Claude detached in their own process group (`server/designs/motion.ts`, `animate.ts`). Coding jobs do not: they are child processes of the data server (`server/workers/providers/cli-worker.ts`). | Coding workers die with the server. The research says "some jobs"; in fact it is every coding job. |
| 3 | Run state outside the worker | Yes. Job JSON files (`job-store.ts`), boot and 30 s reconcile (`live-reconcile.ts`), interrupted jobs marked, landed-but-interrupted jobs re-validated, retry continues from a snapshot commit (`continueFrom` in `job-manager.ts`). This is better than the research assumes. | The run itself cannot resume, only restart. Session ids are captured (`claude-events.ts`, `cli-workers.ts`) but never used. |
| 4 | Approvals in one place | Mostly. The Dashboard inbox merges worker jobs, rebuild gates, Motion credit gates, Operator runs and apply blockers (`server/mission-control/inbox.ts`, `builder.ts`). | Missing from it: Animate reviews (`designs/animate.ts`), held jobs (`workers/hold.ts`), memory proposals at closeout (`tasks/closeout.ts`), chat approvals waiting in a chat (`chat/chat-service.ts`). |
| 5 | Reviewed memory with a source | Yes, done well, and the research marks it as a gap by mistake. Workers end with `Remember:` lines; a person keeps or drops each at closeout (`server/memory/proposals.ts`, `context-builder.ts`). Ownership ranks are in code (`shared/memory-ownership.ts`). | Only workers propose. Chats and failed jobs never do. |
| 6 | Plain files carry the rules | Partly. Every worker gets the same brief with standing rules (`context-builder.ts`). Claude Code loads the project's `CLAUDE.md` (`--setting-sources project` in `cli-workers.ts`). | Codex reads `AGENTS.md`, not `CLAUDE.md`. The AgentOS repo has no `AGENTS.md`, so 62 Codex jobs never saw the repo's conventions (zod, `execFile`, test placement). |
| 7 | Several CLIs, one dashboard | Yes. Claude Code, Codex, Grok Bot, Ollama, Hermes, Cursor, Gemini behind one job model (`workers/registry.ts`), active work and attention order (`mission-control/active-work.ts`, `attention.ts`). | Nothing big. Attention order is by type then age, which is fine. |
| 8 | A different agent checks the work | Partly. Review reads git and the brief, never the worker's own word (`review-builder.ts`). Chromium browser check for web (`browser-check.ts`). | In plans-only mode the reviewer is "Claude Code first, then Codex" (`server/ai-stack/plan-text.ts`) whatever made the work. A Claude Code job is reviewed by Claude Code. Non-web projects get build checks only. |
| 9 | Budget limits and handoff | Partly. Token ledger and subscriptions (`server/usage/`), advisory USD budgets (`budgets.ts`). Fallback exists but only from a local (Ollama) attempt (`nextFallback` in `route-policy/dispatch.ts`). | No idea of plan windows. A plan-limit failure is a plain failure; the owner must notice, wait, and retry by hand. 22 jobs failed this way. |
| 10 | Tool output not trusted | Chat: three levels and a denylist (`chat/permission-level.ts`, `chat-permission-policy.ts`). Codex runs in its own sandbox (`--sandbox workspace-write`). Routines send to the phone with no model (`routines/install.ts`). | Claude Code workers allow `Bash(node:*)` and `Bash(npm:*)` (`CLAUDE_ALLOWED` in `cli-workers.ts`). `node -e` can read `.env` or write outside the worktree, so the deny rules sit in the prompt layer, not under the shell. Grok Bot has no sandbox at all. |
| 11 | Reach from a phone | Outbound only. Hermes cron sends AgentOS text to Telegram (`server/routines/`). The server listens on `127.0.0.1` only (`server/index.ts`). | No way to approve or answer from the phone. Not yet run for real, per memory notes. |
| Start-up | Rigid form | Being rebuilt by others (see top). | Out of scope here. |

## 2. Features, ranked

Ranked by value to the owner against effort. Size: S under a day, M a few days, L a week or more.

### 1. Talk to a job

- **Problem.** The owner wants to build like in a Claude Code chat. Today a job is one shot. To correct it, he sends it back or re-runs with an edited brief, and the worker starts a fresh session with no memory of the last one. Chats can start jobs but cannot work in a project (Coder mode was removed in `b98e52d`).
- **What it does.** A message box on the job page. Each message resumes the same worker session in the same worktree (`claude -p --resume <id>`, `codex exec resume <id>`). Review and landing stay as they are. The agent page's Steer button starts working for real workers.
- **Plugs into.** `server/workers/job-manager.ts` (`steerJob`), `server/workers/worker.ts` (`steer?`), `server/workers/providers/cli-workers.ts` and `claude-events.ts` (session id), `src/features/workers/job-detail-page.tsx`, `src/features/agent/hooks/use-agent-run.ts`.
- **Size.** M. **Risk.** Medium. A resumed session must run in the same folder, so the worktree must stay until the conversation closes. A chat that never ends keeps a worktree.
- **Test.** Unit: resume args built from a stored session id; a job with no session id refuses with a clear message. E2E with the mock worker: send two follow-ups, see both in the event log. One real run with Claude Code and one with Codex.
- **Verified:** only `mock-worker.ts` implements `steer`; Claude session ids are stored and never read; Codex's reader does not capture its thread id; both CLIs have a resume command on this Mac. **Inferred:** resume keeps enough context to be worth it on long jobs.

### 2. Coding workers survive a restart

- **Problem.** Any save in `server/` restarts `tsx watch` and kills every running job. 13 jobs died this way, and the memory note lists four separate incidents, some caused by Claude itself.
- **What it does.** Start CLI workers detached, writing their output to a file, the way Motion already does. On boot, reattach by pid and read the file from where it left off. If the pid is gone, settle the job from its output and git state.
- **Plugs into.** `server/workers/providers/cli-worker.ts`, `server/workers/live-reconcile.ts`, `server/workers/job-manager.ts` (`reconcileInterruptedJobs`). Reuse `detachedRunShouldSettle` from `server/designs/motion.ts`.
- **Size.** M to L. **Risk.** Medium. Orphan processes if settling is wrong; a cancel must kill the whole process group.
- **Test.** Unit: settle rules for live pid, dead pid with result, dead pid without result. Integration: start a mock CLI script, restart the manager, see the job complete. Cancel kills the group.
- **Verified:** coding workers are not detached; Motion and Animate are. **Inferred:** the Motion pattern fits Codex and Claude Code with small changes.

### 3. Plan-limit handoff

- **Problem.** 22 jobs failed on "session limit", "credit balance is too low" or a Grok free limit. Each one waited for the owner to notice and retry.
- **What it does.** Recognise plan-limit errors as their own failure kind, read the reset time when the message gives one, and pick one action the owner sets once: continue on the other plan now (Claude to Codex or back), or wait and retry at the reset time. The retry continues from the snapshot commit, so no work is redone.
- **Plugs into.** `server/route-policy/dispatch.ts` (`failureInfo`, `nextFallback`), `server/workers/job-manager.ts` (`retryJob`, `continueFrom`), `server/ai-stack/settings.ts` (`PLAN_AIS`), the AI Stack tab.
- **Size.** S to M. **Risk.** Low. A loop if both plans are out; cap it at one handoff and one timed retry.
- **Test.** Unit: classify the real error strings from the job store; the handoff is refused after one try and after a cancel. Unit: reset time parsed from the Claude message.
- **Verified:** fallback today only fires after a local attempt; the error strings are in the job store. **Inferred:** the reset time is in most Claude limit messages.

### 4. Worktree sweep

- **Problem.** 43 finished jobs still hold worktrees. The disk has 4.9 GB free, and a full disk broke the test suite on 2026-11-13.
- **What it does.** Remove worktrees of completed, rejected and cancelled jobs at once, and of failed jobs after 14 days. Snapshot a failed job first, so a later retry still continues. A button in Operations → System, plus a run at boot.
- **Plugs into.** `server/workers/worktree.ts` (`removeWorktree`, `snapshotWorktree`), `server/cleanup/routes.ts`, `src/features/operations/system-tab.tsx`.
- **Size.** S. **Risk.** Low, if it skips any job that is live, held, or has an open conversation (feature 1).
- **Test.** Unit: which jobs qualify; a live job's worktree is never touched; a failed job is snapshotted before removal.
- **Verified:** the counts above. **Inferred:** real space saved is less than 26 GB because of APFS clones.

### 5. The maker never reviews itself

- **Problem.** In plans-only mode the reviewer is Claude Code first, so Claude Code reviews its own kind of work. The research's strongest point is that a separate judge is easier to make strict.
- **What it does.** Pass the maker's worker to the review call. Review Claude Code work with Codex and Codex work with Claude Code; fall back to the same one only if the other is off, and say so on the job.
- **Plugs into.** `server/ai-stack/plan-text.ts` (`ORDER`), `server/hermes/worker-review.ts`, `server/hermes/client.ts`.
- **Size.** S. **Risk.** Low. Codex text answers may parse differently; the schema check already exists.
- **Test.** Unit: order flips with the maker; the fallback is recorded on the review.
- **Verified:** the fixed order. **Inferred:** quality gain; check by comparing a week of reviews.

### 6. One list of everything waiting

- **Problem.** Four kinds of waiting work are not in the Dashboard inbox, so they are found by visiting each screen.
- **What it does.** Add Animate reviews, held jobs, unsaved memory proposals and pending chat approvals to `aggregateInbox`, each linking to where it is answered.
- **Plugs into.** `server/mission-control/inbox.ts`, `builder.ts`, `server/designs/animate.ts`, `server/workers/hold.ts`, `server/tasks/closeout.ts`, `server/chat/chat-service.ts`.
- **Size.** S to M. **Risk.** Low. Noise if every proposal shows; group per job.
- **Test.** Unit per source, like the existing `rebuildInbox` tests.
- **Verified:** these sources are absent from `mission-control/`.

### 7. Project rules reach every CLI

- **Problem.** Codex jobs on the AgentOS repo never read `CLAUDE.md`, so they miss its conventions. CI catches some, after the work is done.
- **What it does.** When a project has `CLAUDE.md` and no `AGENTS.md`, put the rules into the brief for workers that do not read `CLAUDE.md` (Codex, Grok, Ollama). Do not write files into the repo.
- **Plugs into.** `server/workers/context-builder.ts`.
- **Size.** S. **Risk.** Low. Long rule files cost tokens; cap the length.
- **Test.** Unit: a Codex brief includes the rules, a Claude Code brief does not repeat them.
- **Verified:** no `AGENTS.md` in the repo; Claude Code loads project settings.

### 8. A limit under the shell for Claude Code workers

- **Problem.** The deny list blocks `git push` and `.env` reads by tool name, but `node -e` is allowed and can do both. The research (AaOS preprint) says this is how agents get round per-tool checks.
- **What it does.** Run Claude Code workers with its own sandbox turned on through `--settings`, writes limited to the worktree and git folder, like Codex already is.
- **Plugs into.** `claudeCodeArgs` in `server/workers/providers/cli-workers.ts`, `server/workers/git-sandbox.ts`.
- **Size.** S to M. **Risk.** Medium. `npm install` needs the network; some builds may break. Try on report-only jobs first.
- **Test.** A real job that tries `node -e` to read `.env` fails; a normal build job still passes.
- **Verified:** the allow list. **Inferred:** Claude Code's sandbox setting works headless on this version. Check the docs first.

### 9. Checks for apps and desktop software

- **Problem.** Only websites get a real check (Chromium at five widths). A Tauri or Expo job is judged by `npm run build` alone.
- **What it does.** Once the project kind exists (being built), run a kind-specific check: Tauri build and a launch screenshot, Expo export and an iOS simulator screenshot. Findings use the same review format.
- **Plugs into.** `server/workers/browser-check.ts`, `server/workers/validation.ts`, `server/workers/verifiable.ts`.
- **Size.** L. **Risk.** Medium. Slow checks and flaky simulators.
- **Test.** Unit: check chosen by kind. One real run per kind.
- **Depends on** the project-kind work.

### 10. Harness report

- **Problem.** The research warns that harness parts become dead weight as models improve. Nothing shows which parts still earn their place.
- **What it does.** A monthly page from the job store: failures by kind, how often each review rule fired, fallbacks used, send-backs per job. Each row says keep, fix, or remove.
- **Plugs into.** `server/workers/metrics.ts`, `server/evals/`, Operations.
- **Size.** M. **Risk.** Low.
- **Test.** Unit on a fixture job store.

### 11. Answer from the phone

- **Problem.** Approvals wait until the owner is at the desk.
- **What it does.** A small read-and-approve page reachable only over Tailscale, linked from the existing Telegram routines. No Telegram reply parsing, so no model reads incoming text.
- **Plugs into.** `server/index.ts` (bind), `server/routines/feeds.ts`, the inbox from feature 6.
- **Size.** M. **Risk.** High. It opens the server beyond `127.0.0.1`; needs its own token and a short route allowlist.
- **Test.** Requests from a non-Tailscale address are refused; only approve routes are exposed.

## 3. Do first

1. **Plan-limit handoff (3).** Small, and it removes the most common failure that wastes the owner's time. No dependencies.
2. **Coding workers survive a restart (2).** Removes the second most common failure and the most painful one. Build it before feature 1, because a conversation that dies on every save is worse than a one-shot job.
3. **Talk to a job (1).** The biggest step towards "build like in a Claude Code chat". It reuses the detached runner from feature 2 and the worktree rules from feature 4.

Order: 3, then 2, then 1. Feature 4 (worktree sweep) is a few hours and the disk is nearly full, so do it alongside 3.

## 4. Do not build

Ideas that do not fit a single-user local tool, or already exist:

- **Agent swarms or parallel makers per task.** One coding job per repo at a time is a rule for good reason (fast-forward landing). The research itself says gates beat swarms.
- **A hosted controller, remote sandboxes, teams, roles.** One owner, one Mac.
- **A hard USD kill switch.** `server/usage/budgets.ts` explains why: killing a half-done job costs more than it saves. Plan limits (feature 3) are the real limit now.
- **A second router, memory store or dev-server runner.** All exist. Vector memory, Honcho or Notion sync would break the ownership ranks.
- **Webhooks through a public tunnel, Hermes kanban.** Already rejected in `docs/routines/README.md`.
- **A new memory-lesson system.** `Remember:` proposals already do this (pattern 5).

Harness parts that look like dead weight now (check before removing):

- **Hermes picking between cloud workers** (`routeJob` in `server/hermes/worker-routing.ts`, called from `route-policy/dispatch.ts`). In plans-only mode this is a whole Claude call per job just to choose between Claude Code and Codex. The deterministic pick already exists. Verified the call; the time cost is inferred.
- **The `steer` hook** on workers. Only the mock implements it, so the agent page offers a Steer that fails on real workers. Build feature 1 or hide it.
- **Gemini, Cursor and Hermes workers.** Gemini and Cursor have no jobs; none of the three are in `PLAN_AIS`, so plans-only mode can never pick them.
- **USD budgets** while plans-only is on. Plan runs record no cost, so the budget screen mostly watches zero. Inferred.
- **Unrouted Automations page** (`src/features/automations/automations-page.tsx`, `automation-row.tsx`). Only helper functions from that folder are still imported.
- **Hermes persona workarounds** (review schema as a system message). Needed only while Hermes does reviews; under plans-only it does not. Keep until Hermes is fully off.
