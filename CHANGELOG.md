# Amy-PPT Changelog

## Unreleased (feat/designer-distillation)

- **Case Study 02 (12-Archetype Full Coverage), Original Black-Gold Visual Kit & PowerPoint Engine Fixes (`I-29`, `I-30`)**:
  - Backported ECMA-376 `CT_TableCellProperties` normalizer (`src/main/io/html-pptx/table-ooxml-normalizer.ts`, wired into `src/main/io/export-handlers.ts`, with unit tests in `tests/unit/html-pptx/table-ooxml-normalizer.test.ts`), reordering `<a:lnL/R/T/B>` before `<a:solidFill>` inside native DrawingML `<a:tbl>` cells so PowerPoint preserves custom borders instead of falling back to solid black gridlines (`I-30`).
  - Upgraded `scripts/designer-workflow/fonts.py` (`test_workflow.py`) to eliminate Simplified Chinese (`0x0804`) Windows PowerPoint SimSun fallback on dual-weight embedded CJK fonts by preserving `OS/2.ulCodePageRange1` CP936 (`0x00040000`) after subsetting, normalizing Regular `FullName`, writing distinct localized `(3,1,0x0804)/(3,1,0x0404)` typographic family records (`<Family> ZH`), and warning when variable CJK fonts are instantiated (`I-29`).
  - Distilled a 100%-original, third-party-IP-free reusable material kit (`resources/designer-kits/hextech-black-gold/`, Apache-2.0: 6 dark-gold 1600×900 matte stages, 10 self-authored geometric SVGs, 19 3× transparent PNG ornaments & PowerPoint-safe hairlines, plus showcase preview `docs/showcase/designer-kits/hextech-black-gold-kit.jpg`).
  - Published sanitized Case Study 02 (`docs/design/designer-workflow-case-study-02-golden-spatula.md`, covering all 12 `dianshi-qwq` archetypes `A01`–`A12`, v1 86 → v2 96/100 PASS, `cli.py verify --delivery final` 8/8 & 12/12 ROI PASS), appended `I-29`/`I-30` to `docs/design/generation-issue-log.md`, refined `docs/DESIGNER-WORKFLOW.md` (`amy://designers/workflow`), and showcased both Case Studies 01 & 02 in `README.md`.
- **Amy Designer Workflow 1.0 (8-Stage Dual-Track Production SOP & Offline CLI Toolkit)**:
  - Productized the battle-tested 8-stage dual-track designer production workflow (`docs/DESIGNER-WORKFLOW.md`) as a single source of truth imported via `?raw` into `src/server/mcp/designer-tools.ts`, exposing MCP Resource `amy://designers/workflow` (total **18 Tools · 8 Resources · 4 Prompts**) and upgrading prompt `amy_designer_workflow` with optional `track` (`auto | archetype | custom`) and `delivery` (`draft | final`) parameters.
  - Added reusable offline production CLI (`scripts/designer-workflow/cli.py`, also runnable via `pnpm run designer:workflow`) with four subcommands: `fonts` (GB2312 6,763 Hanzi ∪ manuscript Regular 400 + Bold 700 static TTF builder with read-only `fsType=0` & post-reopen `cmap` verification), `frame` (4-neighbor BFS interior alpha window mask & composite with leak-to-border guards), `svg` (selective 3× transparent PNG pre-rasterizer via `playwright-core` with full network/script blocking and SHA-1 dedup), and `verify` (OOXML L2 audit, Windows PowerPoint COM 1600×900 back-render L3, temp-copy live edit/save/reopen L4, per-ROI contrast checks, and honest 3-state `passed | failed | not_run` exit-code reporting).
  - Documented Case Study 01 (`docs/design/designer-workflow-case-study.md`, v1 83 → v2 96 → v3 98/100) and appended issue-ledger entries `I-27` (CJK EOT little-endian & pristine single-TTF embedding fix in `font-collect.ts`) and `I-28` (thin vertical divider visibility in PowerPoint via per-ROI pixel auditing), plus added an original architecture diagram (`docs/assets/designer-workflow-architecture.svg`) and fixed stale CLI flags in `docs/DESIGNER-DISTILLATION.md` and MCP counts in `README.md`.
- **Designer Distillation Engine & Dual-Render Font Pipeline**:
  - Added reusable offline designer distillation CLI (`scripts/distill-designer/cli.py`), first zero-PII public designer skill pack (`resources/designer-skills/dianshi-qwq/`, 5 UI families × 12 archetypes distilled from 64 portfolios / 1,047 qualified slides), 3-layer official website font evidence (`fontEvidence`), MCP custom font bundling (`assets/fonts/`), OOXML embedded font inspection, and root-cause fixes for CJK EOT embedding in `src/main/io/html-pptx/font-collect.ts`.

## 2.0.0 - 2026-12-26 (Pure Web Edition + Unified Rules v4)

- **100% Pure Web Architecture (Electron Removed)**: Replaced Electron, `electron-builder`, `electron-vite`, `<webview>`, and `safeStorage` with a dual-origin Node 22 HTTP/SSE server (`:3210` API/SPA + `:3211` isolated preview origin), typed `postMessage` editor bridge (`AMY_PREVIEW_PROTOCOL`), `playwright-core` Chrome/Edge render pool, and AES-256-GCM (`enc:v2:`) credential storage.
- **Streamlined SaaS Web UI + Unified Amy Warm Coral Theme**: Rebuilt the Web shell with a collapsible sidebar, top utility header (unified-rules pill, active model quick-switcher, theme/language switchers), dot-canvas centered single-card Home page (attached `Quick Generate PPT` & `PPT Beautify / Import` folder tabs, unified prompt/paste/upload input, 3 bottom controls, 4-column style gallery with `+ Upload Enterprise Template` first card), and clean linear project workbench. Eliminated legacy sage green leaks and `.rounded-full` CSS overrides.
- **Fused `oh-my-ppt` v3.2 Capabilities**: Expanded built-in styles from 44 to **84 styles** (`manifest.json` `5.0.1`), upgraded `@arcsin1/html2pptx` to `0.2.1` and `@arcsin1/presentation-editor-runtime` to `0.0.8`, added local PDF parsing via `unpdf`, and added AI style recommendation (`styles:recommend`).
- **Unified PPT Rules (Schema v4 SSOT) & Anti-Habit Hard Gates**: Consolidated all composition & quality rules into `src/shared/layout-rules.ts` and a dedicated `/rules` page shared with Settings. Enforced 7 default-on bad-habit bans (zero footer/page-number/source micro-text, zero content-slide title subtext, zero eyebrow kickers, zero module micro-subtitles, zero forced bottom takeaway bars, zero fake web UI/emoji icons, strict font floor closing the 12px auxiliary loophole) across prompts, DOM static gate, rendered validation, all 84 sanitized styles, all 10 bumped system skills (`3.0.0`), and runtime legacy DB snapshot sanitization.

## 1.0.5 - 2026-08-30

- Added per-profile subtitle and takeaway controls: a three-mode "slide subtitle" setting (on / off on content slides with cover and section pages kept / off everywhere, default content-off) plus the existing takeaway-line setting now defaults to off, both injected through the shared composition profile so generation, retries, edits, beautify, and style switches inherit them.
- Rebuilt the style-management page: live built-in/custom counts replace the stale "70+" claim, the import menu gains an AI-parse entry routing to the new-style page, and the new-style template is now a structured scaffold (positioning line, required concrete hex colors, typography, title-band layout, components and charts, whitelist-constrained animation, use case, avoid) matching what the generation pipeline consumes.
- Made render validation resilient: the hidden validation window stays warm across pages with bounded page loads (15s, active stop), timeouts are classified as environmental so timed-out-but-persisted pages degrade to a warning instead of failing whole decks, and cross-page quality rules now evaluate the pages that did render.
- Fixed the locked-layout pipeline end to end: builtin skeletons now ship the page-contract shell (guard root + content wrapper, re-seeded via a version bump), legacy skeletons get an idempotent `ensurePageShell`, cloned list items stay inside the page root, locked pages are recolored onto the design-contract palette by luminance rank, semantic slots (kicker/subtitle/footer) are filled from the outline instead of shipping sample copy, and cover/ending pages no longer lock onto the primitive builtin skeletons — they return to LLM creative generation.
- Made placeholder images actually appear: the outline planner now receives the image policy with the full image-slot layout catalog, source-plan decks (which bypass the planner) get deterministic rotating image-slot assignments, and placeholder mode silently skips AI background generation instead of warning about a missing image model.
- Made model retries self-correcting: `data-anim` validation errors list the full allowed type whitelist, unknown icon ids are auto-corrected on unique kebab-prefix matches (`graduation` → `graduation-cap`) with fuzzy candidates otherwise, and unexpected write-tool exceptions are logged and surfaced into retry feedback instead of the misleading "the model never called the write tool".
- Added a generation issue log (`docs/design/generation-issue-log.md`) recording eleven real-run defects with root causes, fixes, and verification; PROJECT_STATUS links it as the intake point for new real-run defects.

## Unreleased

- Added a card-grid view to the thinking page-outline panel: list/grid toggle, 16:9 slide-style placeholder cards (three per row, panel auto-widens), and dialog-based per-page outline editing.
- Fixed a generation retry dead loop: when a page write was rejected by quality validation (e.g. `font-below-floor`) and the model never re-called the write tool, the outer "page not written" error now preserves the last validation details, and retry prompts teach the explicit font-size fixes (canvas floors, auxiliary-text marking) instead of looping until retries are exhausted.
- Unified the title band across generated decks: reversed the three "vary title position" instructions (system prompt, layout skill, expert profile), promoted the title band to a deck-level hard contract, and upgraded `deck-title-anchor-drift` to an error-level check that also compares title font sizes against the deck median.
- Raised presentation-scale typography and icon defaults on the 1600×900 canvas: body 20→24px, module title 24→28px, slide subtitle 26→28px, slide title 40→48px (aligned with the runtime 48px title clamp), emphasis 52→56px, icon backing 52→64px, and card padding 24→32px; the composition profile now requires cutting copy before shrinking type when the height budget is exceeded.
- Split the oversized core files into maintainable modules with no behavior change: `db/database.ts` (3758→2767 lines) now delegates to `db/records.ts` (row/union types), seven `db/repositories/*` classes, and `db/services/*`; `generation/agent-runner.ts` (2595→1800 lines) extracted `generation/planning/*` (deck/page planners, design-contract builder, model JSON parsing) and `agent-stream-processor.ts`; `pages/session-detail.tsx` (1894→1270 lines) moved its UI and logic into `components/session-detail/*` (98 files: `hooks/`, `ai-panel/`, `workspace/`, `preview/`, `sidebar/`, `modal/`, etc.); `PreviewIframe`/`HtmlEditorCanvas` share the new `components/presentation-webview/*` runtime helpers.
- Realigned regression tests with the refactored layout: source-contract assertions now read the new module paths (`db/records.ts`, `useSessionGenerationEvents.ts`, `presentation-webview/webview-utils.ts`), layout-profile expectations follow the raised typography defaults, the update-manifest URL follows the renamed `Amy-PPT-Agent` repository, and the symlink-escape test self-skips on Windows without symlink privilege.
- Completed the db layering: `db/database.ts` (2746→2039 lines) now also delegates generation runs/jobs/pages to `repositories/generation-run-repository.ts` and session pages/source skeletons to `repositories/session-page-repository.ts` (nine repositories total); the create-data input types moved next to their repositories, and focused repository tests cover the run/job lifecycle, page snapshots, soft/hard deletes, reordering, and skeleton replacement.

## 1.0.4 - 2026-08-27

- Added the plugin-oriented architecture: model provider registry (DeepSeek and Kimi included), typed generation event bus, append-only session event log, and YAML profiles.
- Added the enterprise template workflow: automatic layout harvesting from uploaded PPTX with logo/header/footer filtering, plus a per-page layout control panel (module count, palette, focus, and layout switching without AI round-trips).
- Added visual element preferences so the planner explicitly charts image and table usage into the outline.
- Added structured content packages with `value` / `unit` / `priority` on key points and deterministic locked-layout filling.
- Improved workflow performance: shared prompt-rule deduplication, non-blocking visual review, parallel background generation, and a preflight spec gate.
- Mapped 503/502 service-unavailable responses into the rate-limit backoff class alongside 429.
- Unified the five UI themes across every page and fixed a layout-library write recursion that could exhaust disk space.

## 1.0.3 - 2026-08-18

- Added GLM-5.2 reasoning-mode compatibility and fixed shutdown crashes.
- Added automatic rate-limit backoff, configurable generation concurrency, and quota-aware failure reporting.
- Switched model validation to streaming and raised the output-token ceiling to reduce truncated full-page generation.
- Added an explicit image-placeholder mode with semantic replacement guidance.
- Applied the five application themes to conversation creation, quick creation, and session workflows.
- Added the reusable Windows GitHub release publishing script.

## 1.0.2 (Not separately released; included in 1.0.3)

- Restricted renderer IPC access to an explicit channel allowlist and hardened main-window and WebView navigation.
- Kept stored text and image-model credentials in the main process and bound credential reuse to the original provider endpoint.
- Added staged export output, session runtime refresh before export, and failure cleanup that preserves existing targets.
- Improved session, editing, preview, and recovery failure handling with focused regression coverage.
- Normalized generic and GLM model responses while preserving streamed tool calls and actionable errors.
- Made `minimal-white` the stable fallback style across standard and Thinking generation flows.
- Hardened render-readiness validation, incomplete-page rejection, and failed-page retry behavior.
- Added continuous type-check and unit-test verification and aligned release metadata and documentation.

## 1.0.1

- Added the three-level font system, reusable font schemes, and generated deck backgrounds.
- Curated 44 presentation-oriented styles and expanded the universal layout catalog to 39 compositions.
- Added semantic template roles, fidelity guards, per-slide visual-format planning, and editorial diagram guidance.
- Added repeated-failure escalation, render-level visual review, and chart-pattern recall.
- Improved GLM compatibility, page retry selection, thumbnail recovery, and targeted regression coverage.

## 1.0.0

- Established Amy-PPT as an independent desktop product identity.
- Added multiple application UI themes with Warm Apricot Coral as the default direction.
- Added editable Layout Rules and an expert Markdown editor.
- Added a 28-layout universal presentation library covering 1-6 text modules, mixed image/text compositions, and 2/3/4/6-image galleries.
- Added deterministic adjacent-slide silhouette rotation and persisted layout/image-slot recovery across retry, edit, template, and style-switch flows.
- Added opt-in per-slot AI image generation with replaceable placeholder fallback.
- Added controlled page persistence, rendered-page checks, rollback, and generation recovery.
- Added deck-level visual consistency review and bounded repair.
- Added deterministic and LLM-assisted presentation narrative review.
- Added source-document planning and page-scoped retrieval for document-to-PPT generation.
- Preserved editable HTML/PPTX workflows, style management, templates, fonts, and media tools.
