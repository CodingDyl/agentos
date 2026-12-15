# Website build flow v2: references, storyboards, hero, three build modes

Branch: `feature/reference-storyboard-flow`. Owner: Dylan. Written 2026-12-15.

## What changes

Today: workspace, capture, research, **hero** (three full design systems), build, functions, preview.

New order (eight stages):

1. workspace
2. capture
3. research
4. **storyboard** (new, gated): three low-fidelity storyboards. Owner picks one.
5. **hero** (gated): three hero-only concepts. Owner picks one.
6. build (gated)
7. functions (gated)
8. preview

Plus, at the start of a rebuild:

- **References.** The owner adds links, uploads images, or picks from the Taste Vault. Every link and upload is saved in the Taste Vault. They are attached to the workspace, so workers see them.
- **Build mode.** Three choices:
  - `website`: plain website.
  - `website_crm`: website plus CRM, quotes and/or booking, with an admin portal in the same site.
  - `software`: full software. The owner writes a prompt (`softwareBrief`). No templated walkthrough.
- **Skills.** Every worker job gets the design and build skills it needs, not only `website-design-direction`.
- **2026 practice.** Rules from `docs/website-build-practices-2026.md` are in the worker briefs and a skill.

## Contract (every task follows this)

In `shared/website-rebuild-types.ts`:

- `RebuildStageIdSchema` gains `"storyboard"`, between `research` and `hero`, `gate: true`.
- `BuildModeSchema = z.enum(["website", "website_crm", "software"])`, default `"website"`. Exported `BuildMode`, `BUILD_MODE_LABEL`.
- `RebuildFunctionSchema` gains `"crm"` and `"quotes"` (`booking` already exists).
- `RebuildStartSchema` gains `buildMode`, `softwareBrief` (max 8000 chars, required when `buildMode` is `software`), `referenceAssetIds` (max 12 Taste Vault asset ids, default `[]`).
- `STORYBOARD_IDS = ["board-a", "board-b", "board-c"]`. Run gains `storyboardChoice`. Approving the storyboard stage needs `choice` from that set.
- Runs created before this change have no storyboard stage. They keep working: the stage is treated as skipped and complete.

Taste Vault reference rules:

- A link is photographed and filed through `addUrlReference`. An upload is filed as a `reference` asset. Both return an asset id.
- The start form sends only `referenceAssetIds`. The workspace stage attaches them to the workspace (`attachedTo`).
- Selecting from the library needs no new copy: it only passes the asset id.

Added after a second read of the request and a look at the live Castrol run:

- **References come first.** The start form opens with references, before the brief.
- **Hero means hero.** Today's brief asks for "one finished, working page", so workers write whole pages. It must ask for the hero only: navigation, hero and nothing below it.
- **Software stays in the same website.** `software` builds the site and the software in one repository, from the owner's prompt, with a written spec first.
- **The plan can change after the start.** `POST /api/rebuilds/:id/plan` edits mode, prompt, features and references on a run that already exists, until the functions stage is approved. It can also move a run from the old flow into the storyboard stage while its hero is not approved.
- **Real runs.** AgentOS runs from this checkout with `tsx watch`. Saving a file in `server/` or `shared/` restarts it and stops running jobs. Nobody retries a run until this is merged.

## Tasks

Phase 1, in parallel, disjoint files:

- **A. Foundation.** Types, store, DB migration, routes, runner, stage kit for the new stage, fields and decisions. Stub storyboard handler that the phase 2 task replaces. Owns `shared/website-rebuild-types.ts`, `server/website-rebuild/{store,routes,runner,stage-kit}.ts`.
- **B. Reference intake.** Server route to add a link, upload an image or list the library for the start form. Client component `ReferencePicker`. Owns `server/taste/*`, `src/features/taste/*`, new `src/features/rebuild/reference-picker.tsx`, `src/lib/agentos/taste.ts`.
- **C. Skills and practice.** `docs/website-build-practices-2026.md`, new `skills/website-build-practices/SKILL.md`, and a skill set for jobs. Owns `skills/`, new `server/website-rebuild/skill-set.ts`.

Phase 2, after A:

- **D. Stage logic.** Storyboard handler, hero reads storyboard and references, build modes in build and functions stages, prompts. Owns `server/website-rebuild/{stages,prompts}.ts`.
- **E. Screens.** Start form (mode, prompt box, reference picker), storyboard chooser, hero page tweaks, stage list. Owns `src/features/rebuild/*` except `reference-picker.tsx`.

Phase 3: full checks, review, PR, merge.

## Done means

`npm run lint`, `npm run typecheck`, `npx vite build`, `npm test` and `npm run test:e2e` pass. New server code has tests. New write routes validate with zod. No `shell: true`. No `.env*` staged.
