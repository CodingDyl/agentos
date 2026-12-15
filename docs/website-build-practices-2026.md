# Website build practices, 2026

The rules the website rebuild pipeline follows, and where each came from. Written 2026-12-15 from `research-2026` notes. Most sources are practitioner writing and skill READMEs, not formal standards. Rules marked (practice) are standard engineering practice with no single cited source. The worker-facing version is `skills/website-build-practices/SKILL.md`.

## Design

1. **Work from one or two concrete references.** Extract type scale, spacing scale, palette roles, layout rhythm and motion character into `DESIGN.md`. Never copy assets, text, logos or exact layouts. Source: uxplanet "5 tips to prevent generic web design in Claude Code"; Trilogy "Fixing Visual AI Slop".
2. **Keep a ban-list of slop tells.** Purple gradients, the default Tailwind palette, stacks of `bg-white shadow-md rounded-lg` cards. Name the tell, then ban it. Also ban overcorrection: no random ornaments or novelty fonts to look "not generic". Source: daisyUI "How to make AI UI less generic"; impeccable anti-patterns; audit-ai-frontend skill.

## Stages and gates

3. **Order: storyboard, hero only, full page, secondary pages.** The hero fixes type, palette and imagery for everything after, so rejecting it early is cheap. Each gate shows 375px and 1440px screenshots and an explicit approve or revise. Approved tokens are written into `DESIGN.md` before the next stage starts. Image and video spend gets its own approval gate. Source: (practice).

## Context for agents

4. **Three layers.** `CLAUDE.md`/`AGENTS.md` for commands, `DESIGN.md` for design intent and tokens, skills for procedures. Keep each short and point at code, because agents copy neighbouring patterns. Source: AWS Builders "AGENTS.md, SKILL.md, DESIGN.md"; Better Stack on DESIGN.md.
5. **Make wrong paths fail mechanically.** Lint rules, typed props, one verification command before any PR. No suppression comments, no `as any`, and flag deleted or weakened tests for human review. Source: Builder.io "How to make AI agents follow your design system".

## Verification

6. **Critique loop on itemized deltas.** Render in a real browser, wait for `networkidle` (skeleton screenshots make critique useless), list specific deltas rather than asking "does this look right?", fix the top three, stop after three rounds. Source: dev.to "The Eyes Have It"; ui-preview-loop skill; TasteSkill v2 write-up.
7. **Automated gates.** Playwright at 375, 768 and 1440 (no horizontal overflow, zero console errors). axe-core for WCAG 2.2 AA. Core Web Vitals targets: LCP under 2.5 s, INP under 200 ms, CLS under 0.1. SEO basics: title, meta description, canonical, sitemap, one h1, structured data. Green checks do not prove good design, so human review stays. Source: (practice); Builder.io.

## Build modes

8. **Three tiers, chosen at intake and stated in the brief.** Source: (practice), no primary source found.
   - `website`: static or CMS, forms to email, no auth, no database.
   - `website_crm`: same repo, `(site)` and `(admin)` route groups, managed auth (not hand-rolled), Postgres, schema and zod validators written first, one vertical slice (a lead form to a CRM row) before breadth, authorization enforced server-side, admin noindexed.
   - `software`: the website and the software in one repository. A spec and a short threat model come first, written from the owner's prompt; there is no feature template.

## Supply chain and generated code

9. **Dependencies are untrusted.** Pin versions, commit the lockfile, verify every new package exists in the registry and is not brand new, and list every new dependency in the PR. A USENIX 2025 study reported about 19.7% of AI-recommended packages did not exist, and 43% of fake names repeated across runs, which makes slopsquatting practical. Source: Trend Micro and VentureBeat write-ups of that study (secondary).
10. **Generated code is unreviewed code.** Secrets stay server-side. Validate every input with zod. Check authorization on every route. Rate-limit public forms. One test per feature. Pin scope in the brief and review diffs so the agent does not over-build. Veracode reported that 45% of AI coding tasks introduced vulnerabilities (2025) and a 2026 pass rate near 56%. These figures come from secondary write-ups; verify them before quoting. Source: Veracode GenAI reports (secondary).
