# AI Agent Workflow

How banqeer work moves from an idea to a reviewed change. Roles and models are
defined in ADR-0003.

## Starting a session

Run Claude Code from the repository root on Opus:

```bash
claude --model opus
```

(or `/model opus` inside a session). Check `/agents` to confirm the four
project subagents are loaded.

## The flow

1. **User defines the task.** A feature, bug, or chore, in plain words.
2. **Main session analyzes.** Reads the relevant docs, checks scope against
   `docs/product/mvp.md` and accepted ADRs.
3. **Architect, if needed.** For anything that touches architecture, the IPC
   contract, the database schema, a new dependency, or an open question,
   delegate to `architect`. It returns a plan and, where needed, a `Proposed`
   ADR.
4. **Main session writes the task spec** in `docs/tasks/NNNN-title.md` from
   `TASK_TEMPLATE.md`.
5. **User approval.** Required for any architecture decision, new dependency,
   schema/IPC change, or scope change. Small tasks within approved design can
   proceed once the user agrees with the plan.
6. **Select the implementer** (see below).
7. **Implementation** strictly follows the task spec. If the spec is wrong or
   incomplete, the agent stops and reports instead of improvising.
8. **Review.** `reviewer` checks the change against the spec, architecture,
   security, and tests. It reports; it never edits.
9. **Validation.** Run the relevant tests, type checks, and linters named in the
   task spec.
10. **Main session reports** what changed, review findings, test results, and
    anything left open.
11. **User reviews and decides whether to commit.** Agents never commit.

## Choosing an agent

| Situation | Agent |
| --- | --- |
| Design question, trade-off, new ADR, unclear requirements | `architect` |
| One component, type, schema, small service, or test with a precise spec | `implementer` |
| Touches both TS and Rust, IPC, concurrency, HTTP engine, DB layer, refactors, hard bugs | `senior-implementer` |
| Any completed change before it is reported as done | `reviewer` |

If an `implementer` task turns out to be larger than specified, it stops and the
main session reassigns it to `senior-implementer`.

Invoke explicitly when you want a specific agent, for example:

```text
Use the architect subagent to evaluate open question Q3 (secret storage).
@"reviewer (agent)" review the changes for task 0004.
```

## Conflict protocol

When any agent finds that a requested change conflicts with an accepted ADR,
the MVP scope, or a task spec, it must:

1. Stop before making the conflicting change.
2. State the conflict: what was asked, which decision it conflicts with, why.
3. Offer options (keep the decision, or propose a superseding ADR).
4. Wait for the main session and, ultimately, the user.

## Guardrails

- No `git commit` / `git push` by agents. Shared settings make these prompt.
- No permission bypass modes.
- No dependency additions without approval.
- No out-of-scope features.
- Subagents cannot spawn other subagents; delegation is done by the main
  session.
