
---
description: CodeAlive UI/UX audit (read-only)
---
Audit CodeAlive's UI/UX in the RUNNING app. Scope is open: any component, flow, state, string, or absence. No code changes. Deliver the report, then stop and wait for my selection.

## Context

CodeAlive is anonymous-first code snippet and file sharing, plus multi-file bundles. Audience: developers sharing code mid-debug, often on mobile, often without an account. Audit both sides of the core task: the sharer (paste -> share -> link) and the recipient (opens the link).
Out of scope, list under "unreachable": real-time collaboration rooms (feature-flagged, no UI yet).

## Setup

1. Read the repo only to map routes, flows and how to run the app. Do not review code quality.
2. Start the dev server if you can. If it needs credentials or services you don't have, do not stub them: ask me for the tab, or use https://codealive.onrender.com read-only. Ask before any write on prod (sign-up, waitlist, upload, save).
3. Flows behind login (workspace, profile, bundles, protected snippets and files) need a session. Ask me for a test account or signed-in tab. Without one, report them as UNVERIFIED; do not sign up on prod.
4. Use whatever browser tool you have (Playwright if installed). If you have none, say so at the top of the report and report only what the code shows, marked UNVERIFIED.

## Method

Never audit from source alone. Walk the core task and count clicks, reads and decisions. Then break it: 400 chars, emoji, double-submit, back, refresh mid-flow, offline, screen reader, 200% zoom, keyboard only, both themes (dark/light), 390px and 1280px. Compare similar components for contradictions. Read every string as a first-timer.
Look especially at: contradictions between what the UI promises and what the server does · missing states (loading, empty, error, partial, offline, slow) · recoverability and destructive actions · wording (jargon, blame, labels that describe the system) · trust (uncertainty, progress, confirmation) · absences · what the recipient sees when a link is locked, expired, missing or needs login.

## Budget

- Prefer text/accessibility-tree snapshots to screenshots; screenshot only when the visual is the evidence.
- Test each flow once per viewport; resize again only if something breaks.
- Stop a surface after two consecutive checks find nothing.

## Evidence per finding

WHERE (route, viewport, selector, file:line) · OBSERVED (literal, past tense) · WHY IT MATTERS (for this audience) · SEVERITY (Blocker/Major/Minor/Preference) · FIX (smallest change). Not observed = "UNVERIFIED: <x></x>". Never infer from convention.
BANNED: linter output, "more whitespace", "better palette", "more modern", unapplied heuristics. A finding that could be pasted into a review of another product unchanged gets deleted.

## Output

1. Map: routes visited, exercised, unreachable.
2. Findings table by severity.
3. What works.
4. The 3 least-confident findings and what to verify.
