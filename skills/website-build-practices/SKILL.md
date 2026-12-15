---
name: website-build-practices
description: The 2026 checklist every website rebuild worker follows at each stage (storyboard, hero, build, functions) and in each build mode (website, website_crm, software). References over copying, a slop ban-list, staged gates, mechanical checks, safe dependencies and secure generated code. Used by agentos-website-to-preview at every stage.
version: 1.0.0
used-by: [agentos-website-to-preview]
---

# Website build practices

Short rules, each one the answer to a way agent-built sites go wrong. The reasoning and sources are in `docs/website-build-practices-2026.md` in the AgentOS repo. Read `website-design-direction` as well for the look of the hero and build.

## Always

- **Three context layers.** Commands live in `CLAUDE.md`/`AGENTS.md`, design intent and tokens in `DESIGN.md`, procedures in skills. Do not restate one layer in another. Point at code instead of describing it.
- **Match the repo.** Copy neighbouring patterns. Do not add abstractions, features or files nobody asked for. Every changed line traces to the brief.
- **Fail wrong paths mechanically.** Lint, typed props, one verification command (`npm run verify` or the repo's equivalent) before you call work done. Never add `eslint-disable`, `@ts-ignore`, `@ts-expect-error` or `as any`. Never delete, skip or weaken a test. If a test must change, say so in your handoff so a person reviews it.
- **Dependencies are untrusted.** Pin exact versions and commit the lockfile. Before adding a package, confirm it exists in the registry (`npm view <name>`), check its age and downloads, and prefer what the repo already has. List every new dependency, with why, in the handoff. Never install from a name you only recalled.
- **Ban list (slop tells).** Purple or blue-violet gradients, default Tailwind palette untouched, stacks of identical `bg-white shadow-md rounded-lg` cards, centered hero over a stock gradient, three feature icons in a row, emoji as icons, Lorem ipsum. Equally banned: overcorrecting with random ornaments, novelty fonts or noise textures to look "not generic".
- **References.** Use the one or two references the owner attached. Extract type scale, spacing scale, palette roles, layout rhythm and motion character. Copy no assets, text, logos or exact layouts.
- **Never invent facts.** Contact details, prices, testimonials, awards and logos come from the captured site or the owner. Leave a visible TODO in the handoff instead of making one up.

## Storyboard stage

- Structure and copy only: grayscale, system fonts, no imagery, no brand styling. Boxes, labels, real headlines and real section order.
- Each storyboard is a different idea of the page's job, not a reskin: different section order, different primary action, different story.
- Show every section's purpose in one line and the single action it drives. Mark where imagery would go and whether it needs generating. Do not generate images here.
- Output a sitemap too: pages, what each is for, where the call to action lives.

## Hero stage

- Hero only. Type, palette, imagery and motion for the top of the page at 1440px and 375px, nothing below it.
- Write the chosen direction into `DESIGN.md` as tokens with a line of intent each (font pair, scale, palette roles, spacing, radius, motion durations and easing). A token records a decision, not just a value.
- Screenshots at 375px and 1440px after `networkidle`. List itemized deltas against the reference and the brief, fix the top three, repeat at most three rounds.
- Image or video generation is a separate approved step with a stated cost. Do not spend without it.

## Build stage

- Build from the approved `DESIGN.md` tokens only. No new colours or fonts that are not in it. Update `DESIGN.md` first if a token is genuinely missing.
- Order: full home page, then secondary pages. Semantic HTML, one `h1` per page, real alt text, visible focus, 24px minimum targets, WCAG 2.2 AA contrast.
- Automated checks must pass at 375, 768 and 1440 widths: no horizontal overflow, zero console errors, axe-core clean for WCAG 2.2 AA.
- Performance targets: LCP under 2.5 s, INP under 200 ms, CLS under 0.1. Size and lazy-load images, preload the hero font, no layout shift from late fonts or images.
- SEO basics: unique title and meta description per page, canonical, sitemap, robots, Open Graph, structured data where it fits.
- Critique loop as in the hero stage, capped at three rounds. Green checks do not prove good design.

## Functions stage

- Forms, email, booking, quotes, CMS and any admin. Start with one vertical slice that works end to end, then widen.
- Secrets stay server-side and never reach the client bundle, a log or the repo. Validate every input with zod on the server. Check authorization on every route. Rate-limit public forms and add a honeypot or equivalent.
- One test per feature, run by the single verification command. Keep scope pinned to the brief.

## Build modes

### website

Static or CMS. Forms send email. No auth, no database, no admin. If the brief seems to need an account or stored records, stop and say the mode is wrong instead of adding them.

### website_crm

- One repo, one framework. Public pages in an `(site)` route group, admin in `(admin)`. The admin is `noindex` and excluded from the sitemap.
- Managed auth (Clerk or Supabase Auth). Never hand-roll sessions, hashing or tokens.
- Postgres. Write the schema and the zod validators first, with migrations. Two to four entities, named in the brief.
- Authorization is enforced server-side, by row level security or a service layer, never only by hiding UI. Middleware plus a per-route check.
- Write the spec before code: entities, roles, state machine (quote draft, sent, accepted; booking pending, confirmed), emails sent, and an acceptance test per feature.
- Vertical slice first, for example a lead form that creates a CRM row an admin can see. Then breadth.
- Transactional email from a server route only. Security review gate before preview.

### software

The website and the software are one product in one repository: public pages in `(site)`, the software in `(admin)` or the route groups the brief needs. The owner's prompt is the source of truth. There is no feature template: build what the prompt says and nothing it does not.

- Before code, write `docs/SOFTWARE-SPEC.md` from the prompt: users and roles, entities and their states, screens, rules, emails sent, acceptance tests, a short threat model (who could misuse what, and what stops them), and any assumption you made where the prompt was silent.
- Then the schema and validators, then one vertical slice end to end, then breadth. One acceptance test per requirement.
- All the `website_crm` rules for auth, database and authorization apply.

## Handoff

End with: what you built, the verification command and its result, new dependencies with reasons, tests changed, anything not checked, and open TODOs for missing facts.
