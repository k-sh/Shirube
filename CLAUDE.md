# Agentic SDLC and Spec-Driven Development

Kiro-style Spec-Driven Development on an agentic SDLC

## Project Context

### Paths
- Steering: `.kiro/steering/`
- Specs: `.kiro/specs/`

### Steering vs Specification

**Steering** (`.kiro/steering/`) - Guide AI with project-wide rules and context
**Specs** (`.kiro/specs/`) - Formalize development process for individual features

### Active Specifications
- Check `.kiro/specs/` for active specifications
- Use `/kiro-spec-status [feature-name]` to check progress

## Development Guidelines
- Think in English, generate responses in Japanese. All Markdown content written to project files (e.g., requirements.md, design.md, tasks.md, research.md, validation reports) MUST be written in the target language configured for this specification (see spec.json.language).

## Minimal Workflow
- Phase 0 (optional): `/kiro-steering`, `/kiro-steering-custom`
- Discovery: `/kiro-discovery "idea"` — determines action path, writes brief.md + roadmap.md for multi-spec projects
- UI mockup (when screens are added or changed): after discovery, create `.kiro/specs/<screen-spec>/mockups/<feature>.html` and show screenshots to the user before asking for requirements/design approval. Follow `.kiro/steering/mockups.md`
- Phase 1 (Specification):
  - Single spec: `/kiro-spec-quick {feature} [--auto]` or step by step:
    - `/kiro-spec-init "description"`
    - `/kiro-spec-requirements {feature}`
    - `/kiro-validate-gap {feature}` (optional: for existing codebase)
    - `/kiro-spec-design {feature} [-y]`
    - `/kiro-validate-design {feature}` (optional: design review)
    - `/kiro-spec-tasks {feature} [-y]`
  - Multi-spec: `/kiro-spec-batch` — creates all specs from roadmap.md in parallel by dependency wave
- Phase 2 (Implementation): `/kiro-impl {feature} [tasks] [--review required|inline|off]`
  - Without task numbers: autonomous mode (subagent per task + independent review + final validation)
  - With task numbers: manual mode (selected tasks in main context, still reviewer-gated before completion)
  - `--review off` skips task-local review; use it intentionally and keep `/kiro-validate-impl {feature}` as the final quality gate
  - `/kiro-validate-impl {feature}` (standalone re-validation)
- Progress check: `/kiro-spec-status {feature}` (use anytime)

## Skills Structure
Skills are located in `.claude/skills/kiro-*/SKILL.md`
- Each skill is a directory with a `SKILL.md` file
- Skills run inline with access to conversation context
- Skills may delegate parallel research to subagents for efficiency
- Additional files (templates, examples) can be added to skill directories
- `kiro-review` — task-local adversarial review protocol used by reviewer subagents
- `kiro-debug` — root-cause-first debug protocol used by debugger subagents
- `kiro-verify-completion` — fresh-evidence gate before success or completion claims
- Use skills explicitly requested by the user and skills relevant to the task's domain, including design, accessibility, and UX.
- Select skills from their descriptions or metadata first, then read only the selected skills and the references needed for the task.
- Follow explicit host and project rules and retain required workflow checks. Do not skip relevant skills just because the task is small.

## Development Rules
- 3-phase approval workflow: Requirements → Design → Tasks → Implementation
- **UI mockups**: for features that add or change screens, make a mockup after discovery and keep it in sync with the design (`.kiro/steering/mockups.md`). Text-only specs are hard to review for screen changes
- Human review required each phase; use `-y` only for intentional fast-track
- Keep steering current and verify alignment with `/kiro-spec-status`
- **Post-implementation review (mandatory)**: after source changes (backend / frontend / e2e / scripts), run `/code-review` and `/security-review` as the closing step of the work — as an extension of `/kiro-impl` after all tasks and final validation, or at the end of a series of changes outside it. Follow `.kiro/steering/review.md` for timing, scope, manual fallback and how to handle findings.
- **Angular components**: create components/pages with `ng generate` (`cd frontend && npx ng g c <path/name>`; `--type=page` for pages). Every component has `.ts`, `.html` and `.css` as separate files — no inline `template` / `styles`. Put styles used by only that component in its `.css`; shared design tokens and shared classes stay in `frontend/src/styles.css`. See `.kiro/steering/structure.md`
- **Branches**: `develop` is protected (changes only through pull requests), so do all work on a topic branch cut from `develop` (`feature/`, `fix/`, `docs/`, `chore/`) and open its pull request with base `develop` (always pass `--base develop`: the GitHub default branch is `main`), squash-merged. Never commit or push directly to `main`; `main` changes only by merging a release pull request from `develop` with a merge commit, which triggers the Release workflow. See `docs/development.md` (ブランチの運用 / バージョンとリリース).
- Follow the user's instructions precisely, and within that scope act autonomously: gather the necessary context and complete the requested work end-to-end in this run, asking questions only when essential information is missing or the instructions are critically ambiguous.

## Steering Configuration
- For spec and implementation work, load the core steering files below from `.kiro/steering/`. Reuse current context rather than rereading unchanged files.
- Load additional steering only when required by project rules or relevant to the task.
- Default files: `product.md`, `tech.md`, `structure.md`, `review.md`, `mockups.md`
- Custom files are supported (managed via `/kiro-steering-custom`)
