# 0003. AI agent roles and model policy

- Status: Accepted
- Date: 2026-11-26

## Context

Banqeer is built with Claude Code. Routing work to the right model keeps cost
low for simple tasks while reserving the strongest model for planning and
critical review.

## Decision

| Role | Where | Model alias | Responsibility |
| --- | --- | --- | --- |
| Main session | Claude Code main thread | `opus` | Architect, orchestrator, decision maker, critical reviewer |
| Architect | `.claude/agents/architect.md` | `opus` | Architecture analysis, plans, ADR proposals, risks |
| Implementer | `.claude/agents/implementer.md` | `haiku` | Small, clearly specified tasks |
| Senior implementer | `.claude/agents/senior-implementer.md` | `sonnet` | Complex, cross-layer, native/frontend integration |
| Reviewer | `.claude/agents/reviewer.md` | `sonnet` | Read-only review of changes |

- Use the aliases `opus`, `sonnet`, `haiku`. Do not pin model version numbers.
- Do not use DeepSeek or any other external model provider.
- Agents never commit, never bypass permissions, and never silently change an
  accepted decision.

## Consequences

- Model upgrades happen automatically through the aliases.
- The main session's model is set by the user (`/model opus` or the
  `--model opus` flag), not by the shared project settings file.
- The workflow is described in `docs/agents/workflow.md`.
