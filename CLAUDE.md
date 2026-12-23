## Agent skills

### Issue tracker

Issues live in GitHub Issues for IiIymik/inventory-api, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default label names are used: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

- After implementing a ticket, stop: it waits for my review. Do not mark it done, close it or push.
- Mark a ticket done only when I say the review passed. Then, in this order:
  1. Commit all of the ticket's uncommitted changes.
  2. Markdown ticket: set its status to `done`, commit that change, then push the commits.
     GitHub issue: push the commits, then close the issue (`gh issue close <number>`).
- Write commit messages in English, in Conventional Commits format.
- Name the ticket in each of its commits:
  - Markdown ticket: its number and name as the scope, e.g. `feat(01-register): add registration endpoint`.
  - GitHub issue: its number, e.g. `feat: add registration endpoint (#12)`.
