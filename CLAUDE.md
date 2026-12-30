# youcrop

- **Language**: write to the user in plain, concise Italian, using everyday words.
- **Reporting**: report only what matters: key results, problems, and deviations from the plan. Mark each problem or deviation with an emoji (e.g. ⚠️).
- **Questions**: when anything is doubtful, unclear, or contradictory, ask before proceeding. Ask every question through the interactive question tool, and give the pros and cons of each answer option.
- **Git**: keep the project in a git repo. Each milestone gets its own branch and ends with a commit.
- **Docs**: every documentation file lives under `docs/`. The one exception is the glossary, which stays at the repo root as `GLOSSARY.md` because the agent skills look for it there. Specs and tickets are working files and stay in `.scratch/`.

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
