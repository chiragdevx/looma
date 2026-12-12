---
name: grill-me
description: Pre-flight Socratic grilling, intent clarification, and explicit approval skill. MANDATORY for ALL prompts that require changing, creating, refactoring, or editing code or database schemas. Prevents premature implementation, stress-tests assumptions, asks targeted questions upfront, and secures explicit user approval before modifying files or executing code.
---

# Grill-Me (Pre-Flight Socratic Clarification & Approval)

> **Inspired by**: Matt Pocock's industry-standard [`mattpocock/skills`](https://github.com/mattpocock/skills) (`grill-me` / `grilling`)  
> **Philosophy**: *Pre-alignment is dramatically cheaper than rework. Never rush to write code based on assumptions.*

---

## 1. Core Principles

1. **Halt Premature Implementation**: The default instinct of an agent is to immediately touch code. This skill completely overrides that instinct. When **ANY** prompt requires changing, adding, refactoring, or editing code, **STOP** before making any edits or running modifying commands.
2. **Surface Unspoken Assumptions**: Every prompt has hidden ambiguities, edge cases, scope boundaries, and technical trade-offs. Interrogate them upfront.
3. **Multi-Tenant & Domain Integrity**:
   - Ensure tenant boundaries (`tenant_id`, isolated data) remain intact.
   - Ensure zero hardcoded merchant/store defaults.
   - Preserve canonical data sources and financial/accounting precision.
4. **Targeted Questioning (The Grill)**: Ask concise, high-signal questions at the decision frontier. Do not overwhelm with theoretical trivia; ask the 1 to 3 highest-priority questions needed to disambiguate the task.
5. **Mandatory Approval Gate**: Summarize your understanding, explain the surgical technical approach, and obtain the user's explicit confirmation/approval before beginning any code modifications.

---

## 2. When to Activate

This skill is **MANDATORY** on:
- **Every prompt that involves modifying, creating, or refactoring code files** (`client/`, `server/`, configs, scripts).
- **Every prompt that modifies database schemas, queries, or migration scripts**.
- **Every feature, bug fix, UI tweak, or workflow adjustment**.
- Any ambiguous, brief, or open-ended request where multiple valid implementation paths exist.

*(Exempt only for purely read-only informational prompts such as "explain how X works" or "what is the current status" where no files are to be edited).*

---

## 3. The 4-Step Grilling Protocol

### Step 1: Pre-Flight Pause & Ground Truth Check
- **Do NOT** call `replace_file_content`, `write_to_file`, or running mutating scripts yet.
- Inspect relevant files, documentation (`AGENTS.md`, `architecture.md`, `status.md`), and database models to establish current ground truth.
- Identify what is clear and what has ambiguity or trade-offs.

### Step 2: Socratic Grilling & Clarification
- Formulate 1 to 3 sharp, decision-critical questions addressing:
  - **Exact Scope**: What is included vs. excluded from this change?
  - **Behavior & Edge Cases**: What is the expected behavior for missing data, errors, or edge cases?
  - **UI / UX Details**: If visual, what styling, layout, or Apple HIG motion interactions are expected?
  - **Architectural Constraints**: Does this impact multi-tenancy, performance, or database invariants?
- Present questions clearly to the user with concise options or recommendations.

### Step 3: Plan Synthesis & Approval Request
- State your synthesized understanding:
  - **Understanding**: Concise reflection of what the user wants to accomplish.
  - **Proposed Surgical Approach**: Specific files to modify, new files to create, and logic changes.
  - **Explicit Approval Request**: Ask the user: *"Does this plan match what you have in mind, and do you approve proceeding with this implementation?"*

### Step 4: Surgical Implementation (Only After Approval)
- **Only after the user approves or answers the questions**:
  - Implement with surgical precision.
  - Verify changes (tests, clean builds).
  - Update `status.md` and present the final walkthrough.

---

## 4. Response Format Template

When grilling the user on a prompt that requires code changes, structure your response as follows:

```markdown
### 🎯 Understanding & Target Scope
[Brief 1-2 sentence reflection of what needs to be changed]

### 🔍 Clarifying Questions (The Grill)
1. **[Core Question 1]**: [Specific ambiguity, scope boundary, or behavioral fork]
2. **[Core Question 2]** (if applicable): [Secondary technical or design question]

### 📋 Proposed Technical Approach
- **Target Files**: [List of files to be modified/created]
- **Key Invariants**: [Zero hardcoded defaults, multi-tenancy, design standards]

> **Ready to proceed**: Please confirm if you approve this approach or if you'd like any adjustments before I start modifying the code.
```
