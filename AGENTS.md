# LOOMA Agent Operating Rules

> **Platform**: LOOMA Commerce Intelligence (Green Pixxel)  
> **Classification**: Permanent AI & Developer Operating System  
> **Audience**: Antigravity, Pair Programming Agents, Subagents, and Human Developers

---

## 1. Mandatory Startup Sequence

**BEFORE performing ANY coding, refactoring, or database modification:**

1. **Read `AGENTS.md`**: Understand operating constraints, safety boundaries, and priorities.
2. **Read `architecture.md`**: Review canonical system design, non-negotiable accounting rules, and product identity models.
3. **Read `status.md`**: Check current working baseline, active environment, and known open issues.
4. **Inspect Relevant Code**: Read the specific files and database models involved in your assigned task.
5. **Check Git Status**: Confirm current branch, clean/dirty state, and recent commits.
6. **Confirm Environment Target**: Verify that you are working exclusively on the local environment (`looma_dev` on `localhost:5432`).
7. **Activate `grill-me` Clarification & Approval Protocol**: Mandatory for ANY prompt requiring code changes, edits, or refactoring. First understand the prompt, interrogate ambiguities and edge cases, ask clarifying questions upfront, and secure user approval before touching code.
8. **Only Then Modify Code**: Proceed with surgical, task-specific implementation.

*Never rely on old conversation history or assumptions instead of current repository truth.*

---

## 1.1 Mandatory Grill & Approval Gate (`grill-me`)

To eliminate "hallucinations of intent" and prevent premature implementation:
- **Mandatory on All Code-Modifying Runs**: On **every single prompt** that requires changing, adding, refactoring, or editing code files or database schemas, the agent **MUST** activate the [grill-me](file:///c:/Pratham/P&L%20Calculator%20Dynamic/.agents/skills/grill-me/SKILL.md) workflow.
- **Never Rush to Code**: Do not touch files, edit lines, or execute mutating scripts until the grill and approval steps are complete.
- **Socratic Clarification**: First interrogate the prompt to uncover subtle details, edge cases, scope limits, and unexpected behaviors. Ask targeted clarifying questions upfront.
- **Synthesized Technical Approach**: Present a concise summary of your understanding and the specific files to be modified.
- **Explicit Approval Gate**: Ask for user approval and wait for user confirmation before executing any code changes.
- **Architectural & Multi-Tenant Integrity**: If any tenant, store, or third-party service is involved, maintain strict `tenant_id` isolation, zero hardcoded defaults, and financial precision.

---

## 2. Source of Truth Priority

When documentation, tests, or past instructions appear to conflict:

1. **Verified Current Code** (What actually runs in `server/` and `client/`)
2. **Verified Database Schema & State** (Current PostgreSQL `looma_dev` tables and constraints)
3. **`architecture.md`** (Canonical system rules)
4. **`status.md`** (Current progress and baseline snapshot)
5. **Existing Test Suites** (Active unit and integration assertions)
6. **Task Prompts & Historical Notes**

*Note: Explicit new instructions from the user override past project decisions, but never silently rewrite architecture without explicit alignment.*

---

## 3. Scope Discipline

- **Strict Boundary**: Only change what the user's specific request requires.
- **Do NOT**:
  - Redesign unrelated views or components.
  - Refactor unrelated backend services or routes.
  - Attempt to fix unrelated legacy tests unless directly required by your task.
  - Touch production systems during local work.
  - Expand a localized bug fix into a system-wide rewrite.
- If unrelated defects or architectural issues are discovered during your work, record them under `## Current Known Issues` in `status.md` instead of silently bloating your scope.

---

## 4. Architecture Protection

- Do not violate the principles documented in `architecture.md`.
- If a user task genuinely requires an architectural change:
  1. Identify the architectural trade-off or requirement clearly.
  2. Implement the change with surgical precision.
  3. Update `architecture.md` to document the new rule.
  4. Append an entry to the `## Architecture Change Log` in `architecture.md`.
  5. Update `status.md`.

---

## 5. Documentation Update Rules

### After Every Meaningful Task:
- **`status.md` MUST be updated**: Record current baseline, update completed checkboxes, record recently completed work, and remove any resolved issues.

### Update `architecture.md` ONLY when:
- System source-of-truth ownership changes.
- Database identity or constraint models change.
- Multi-tenant isolation architecture changes.
- Financial accounting formulas or waterfall definitions change.
- Deployment or infrastructure topology changes.

*Do NOT update `architecture.md` for styling tweaks, minor bug fixes, temporary debugging notes, or daily activity logs.*

---

## 6. status.md Hygiene

- `status.md` must always reflect current ground reality.
- When an issue is fixed, **remove it** from `## Current Known Issues` and record it in `## Recently Completed Milestones`.
- Keep the `## Recently Completed Milestones` section concise (~10 most recent items). Do not let history grow unbounded.

---

## 7. Tenant Safety Rules

- **Universal Multi-Tenancy**: All merchant and business data must be tenant-scoped with `tenant_id`.
- **Zero Brand Defaults**: Never hardcode Buddhaji-specific values into universal code paths:
  - No hardcoded SKUs (e.g. `S5000`, `S256`, `S533`).
  - No hardcoded sourcing costs, landed COGS, or GST slabs.
  - No hardcoded delivery rates, courier fees, or gateway percentages.
  - No hardcoded store domains or connection IDs.
- Tenant-specific values belong strictly in tenant database tables (`products`, `settings`, `financial_cost_rules`).

---

## 8. Financial & Accounting Safety

- **No Silent Zero Defaulting**: Missing financial data (e.g. unconfigured COGS or GST slab) must remain `null`. Never default missing numbers to `0`.
- **Distinguish NULL vs. ZERO**: An unconfigured cost is `null` (requires attention). A verified zero cost (e.g. zero packaging fee) is explicitly `0.0`.
- **Preserve Effective-Date History**: When landed COGS or GST changes, create or update effective-dated records in `product_cost_history` (`effective_from`, `effective_to`). Never overwrite historical intervals.
- **Never Mix Actuals and Projections**: Keep Live Actuals (immutable transaction evidence) strictly separate from Projected Models (forward-looking estimates).

---

## 9. Product Identity Safety

- **Shopify Variant ID is Canonical**: `tenant_id + shopify_variant_id` uniquely identifies a product variant.
- **SKU is NOT Unique Identity**: Do not enforce global SKU uniqueness. Multiple variants can share the same SKU; blank SKUs are valid.
- **Never Mutate Merchant SKUs**: Never append suffixes (e.g. `-V2`, `-COPY`) or fabricate artificial SKUs.
- **Shiprocket Never Creates Products**: Logistics records without catalog matches are unmapped shipments; Shiprocket must never insert rows into `products`.

---

## 10. Database Safety

- **Local Work Target**: Local development must use PostgreSQL `looma_dev` on `localhost:5432`.
- **Fail Loudly**: If PostgreSQL is configured but unreachable, fail immediately. Never silently switch database engines.
- **Safe Migrations**: Write non-destructive, idempotent DDL (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`).

---

## 11. Production Safety & Isolation

- **NEVER** without explicit user instruction:
  - Deploy to Vercel.
  - Connect to or mutate Neon Cloud PostgreSQL.
  - Modify production environment variables.
  - Run production database migrations.

---

## 12. Security & Credentials

- **Zero Secrets**: Never print, log, commit, or write into markdown files:
  - Passwords or database URLs containing credentials.
  - API tokens (Shopify access tokens, Shiprocket tokens, Meta access tokens).
  - JWT secrets or OAuth client secrets.
- Use `.env` files for local configuration and ensure all secrets are covered by `.gitignore`.

---

## 13. Testing Discipline

- Run the smallest relevant test suite first to verify your change.
- When expanding changes, run broader targeted suites (e.g. `productConfigurationReliability.test.js`, `productIdentityMultiTenant.test.js`).
- Never claim "full suite passed" unless the literal entire regression suite was executed and passed 100%.

---

## 14. UI & Frontend Discipline

- **Preserve Business Logic**: UI tasks should not alter backend calculations, accounting formulas, or API contracts unless explicitly requested.
- **Design Tokens**: Use standard CSS custom properties defined in `index.css` (`var(--app-bg)`, `var(--surface)`, `var(--border)`, `var(--text-primary)`).
- **Dual-Theme Support**: Ensure both True OLED Black (`#000000`) dark mode and Executive Slate (`#F8FAFC`) light mode remain visually sharp, high-contrast, and functional.
- **Typography Standards**:
  - Headings / Display: `@fontsource/plus-jakarta-sans` / `@fontsource/inter` (`font-display font-extrabold tracking-tight`).
  - Body / UI: `@fontsource/inter` (`font-sans font-medium` with crisp `-0.011em` tracking).
  - Numbers / Metrics: High-contrast Monospace (`font-mono font-extrabold`).
- **Zero-Truncation Policy**: Never allow numbers, metric tags, or category titles to truncate with ellipses (`..`) in cards or tables. Use balanced multi-row matrices (e.g. 3×2 grid) and `whitespace-nowrap` instead of squishing multi-element data into single tight rows.
- **Universal Provider-Agnostic Source Tagging**: Never hardcode third-party provider names (e.g. `Shiprocket`) in generic UI labels. Use platform-level terminology (e.g. `Source: Fulfillment Truth`).
- **Apple Design & Fluid Motion Standards (Emil Kowalski HIG)**:
  - **Instant Pointer-Down Response**: Provide instant visual feedback on press/pointerdown (`active:scale-[0.98] transition-transform duration-100 ease-out`), not waiting for click release.
  - **Interruptible Transitions**: Never lock out user input during animations; animations must be seamlessly interruptible and reversible mid-motion without jumping.
  - **Critically Damped Spring Physics**: Use damping 1.0 (critically damped, no bounce) for menus, popovers, sheets, and drawers. Reserve slight bounce (damping ~0.8) strictly for momentum-carrying user flicks or drag releases.
  - **Origin-Anchored & Symmetric Spatial Transitions**: Modals, dropdowns, and popovers must expand from and return to their trigger origin (`transform-origin: [trigger]`), entering and exiting along symmetric geometric paths.
  - **Tactile Materials & Depth**: Use smooth frosted glass materials (`backdrop-blur-md`, `backdrop-blur-xl`) with subtle dual-theme inner borders (`border-white/10` / `border-black/5`). Respect `prefers-reduced-motion`.

---

## 15. Task Completion Checklist

Before declaring any task complete:

1. [ ] Requested functionality is verified end-to-end.
2. [ ] Relevant tests pass with zero regressions.
3. [ ] Frontend builds cleanly with `vite build` if client files were modified.
4. [ ] `status.md` is updated with current baseline and completed work.
5. [ ] `architecture.md` is updated ONLY if architectural rules were modified.
6. [ ] Final response summarizes exact changes, verification results, and any open items.

---

## 16. Communication, Context & Thread Hygiene

- **Language & Tone**: Always communicate with the user in **English**, using precise technical language (the user is a technical developer). Be concise and explain what is happening and what comes next clearly.
- **Keep `status.md` Concise**: Automatically trim `status.md` to ~100–150 lines whenever updating it. Never let historical logs, duplicate sections, or old session notes accumulate.
- **Proactive Thread Management**: Proactively tell the user when it is a good time to start a **fresh thread** (for example, after finishing a major feature or before starting an unrelated task), update `status.md` first, and **automatically create the new thread** for the user via the `conversations` API (`CreateConversation`) with a clear starter prompt and clickable link so the user doesn't have to copy-paste anything.
- **Minimize User Effort**: Always do as much of the work as possible yourself (opening/configuring dashboards via the browser agent, updating docs, creating new threads, running servers/checks). Only ask the user for things the agent strictly cannot do (logins, 2FA, payments, or approvals).
- **Proactive File Cleanup (With Permission)**: Whenever outdated, unused, or temporary files/docs are spotted that could confuse future threads or waste context, proactively list them and ask the user's permission before deleting or archiving them.
