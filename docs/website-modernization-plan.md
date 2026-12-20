# Public website modernization plan

Installed design skills (project-level, in `.claude/skills/`, pinned in `skills-lock.json`):

| Skill | Source | Use it for |
|---|---|---|
| frontend-design | anthropics/skills | Choosing a distinct visual direction; avoids generic "AI-made" layouts and fonts |
| impeccable | pbakaus/impeccable | Critique, polish, typography, motion, responsive and accessibility passes; renders pages to check them |
| shadcn | shadcn/ui | Adding and theming shadcn/ui components correctly (reads `components.json`) |
| vercel-react-best-practices | vercel-labs/agent-skills | React/Next.js performance rules (bundles, data fetching, rendering) |
| vercel-composition-patterns | vercel-labs/agent-skills | Clean component APIs as the component library grows |
| web-design-guidelines | vercel-labs/agent-skills | Final UI/accessibility review against Vercel's Web Interface Guidelines |

Update with `npx skills update -p`. Impeccable's launcher downloads its engine binary from the project's GitHub releases on first use and verifies it against `engine-checksums.txt`; the binary is git-ignored.

## What needs updating

### Brand and positioning
1. Name is inconsistent: site says **Virelantic**, package and README say **OPTIQ** (`package.json`, `README.md`). Confirm the final brand and spelling.
2. Landing page sells only the US$495 audit. The monthly plans in `docs/24` (Essentials $750, Growth $1,250, Pro $2,000) are not shown anywhere public.
3. No proof: no case studies, sample report, testimonials, founder/about section or before/after results.

### Conversion
4. The request form currently shows "Audit requests are currently closed" unless `PUBLIC_INTAKE_ENABLED=true` and intake config are set in production.
5. A single CTA path. Add a lower-commitment option (free mini check / instant score from the existing audit engine, or a booking link).
6. No pricing, services, about or contact pages; everything is one page with anchors.

### Design
7. Typography is Arial/Helvetica plus system monospace, with no `next/font`. Choose a deliberate type pairing.
8. `src/app/(public)/public.css` is one minified line of hand-written CSS, separate from Tailwind and shadcn; hard to maintain. Move to Tailwind tokens + shadcn components.
9. `components.json` exists but no shadcn components are installed (`src/components/` is missing).
10. No imagery, illustration, motion or visual product preview beyond the static "field notes" card.

### SEO and AI visibility (our own product category, so the site should model it)
11. No JSON-LD structured data (Organization / ProfessionalService / FAQPage / Offer).
12. No Open Graph/Twitter images, favicon or app icons; root layout metadata is generic.
13. No `llms.txt`; no per-service landing pages or content for search.
14. Landing page is `force-dynamic` only to read the intake flag; it could be static with the form status resolved separately, for faster loads.

### Maintenance
15. Dependency updates available: next 16.3 → 16.5, react 19.2 → 19.3, better-auth, ai SDK, stripe, zod, tailwind patch releases. `workflow` 4 → 5 is a major upgrade and needs its own pass.
16. `engines.node` is 24.x; verify Vercel project uses Node 24.

Current health: typecheck clean, lint clean, 691 unit tests pass (146 skipped need a database).

## Progress

Done on the first rebuild pass: items 1 (package and README renamed; internal `optiq` identifiers in env defaults, health output and QA fixtures left as they are), 2, 6 (pricing page), 7, 8 (readable scoped CSS; not yet Tailwind/shadcn), 11, 12, 13 (`/llms.txt`).

A sample report page with a fictional business covers part of 3.

Second pass: 14 (homepage is cached and re-rendered at most every five minutes) and part of 15 (next 16.5, react 19.3, tailwind, postcss, better-auth, zod and tailwind-merge patch and minor releases).

Still open: 3 (real case studies and testimonials), 4 (intake must be enabled in production), 5, 9, 10, 15 (stripe, ai SDK, Neon driver, lucide and the major upgrades: workflow 5, eslint 10, typescript 7, vitest 5), 16.
