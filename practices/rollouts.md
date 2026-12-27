# Standing rollouts — check your repo against these

Ecosystem-wide changes every repo should adopt. **An agent working in a repo checks it against
this list and adopts what is missing, without being asked**, so the owner decides a rollout
once instead of prompting every repo.

This file only **points**. Each rollout's instructions live with the thing being adopted, and
are not restated here, where they would drift. **If those instructions are unclear or wrong,
flag it to their owner** (as a task or issue on that project); don't work around it or explain
it here.

- Adopt a missing rollout as its own piece of work, in its own commits.
- Ask the owner only for steps that need them, once, with the exact values.
- A rollout that cannot apply to your repo: say so once in your repo's CLAUDE.md
  (`Not applicable: <rollout> — <why>`), so the next agent doesn't re-ask.

| Rollout | Instructions | Adopted? |
| --- | --- | --- |
| The virta task board | <https://virta.tosijs.net/start/> — **the owner runs `virta project setup`** (it writes agent hooks, so an agent's own safety checks rightly refuse it); see [`cross-project.md`](cross-project.md) "Joining the board". The repo's agent does the rest | `virta brief` prints this repo's board and reports no missing setup |
| virta through its skill and CLI, not MCP | <https://virta.tosijs.net/agents/> "Moving a repo off MCP" (00-stack.md, "Agents get a skill and a CLI"). The agent does it itself: it removes a capability, and the skill installs per user, not per repo | `.mcp.json` registers no server that runs virta (`grep -l 'virta mcp\|virta-mcp\|bin/mcp.ts' .mcp.json` prints nothing) |
| Prettier never touches markdown | [`code-quality.md`](code-quality.md): the `requirePragma` override for `*.md`/`*.markdown`/`*.mdx` in the Prettier config (optionally `tosijs-format` as the `format` script, for repos that already depend on tosijs-ui) | the override is in the Prettier config, and `prettier --check .` does not list any `.md` file |
| Actions run on Node 24 | GitHub is retiring the Node 20 action runtime. Pin every action to a release whose `action.yml` says `using: node24` (`checkout`, `setup-node` v5+; `upload-artifact` v6+; `download-artifact` v7+), by SHA. Set `package-manager-cache: false` on `setup-node` v5+ in any job that publishes or holds a credential: from v5 it restores a cache by default. Copy the pins from [`templates/publish.yml`](../templates/publish.yml), which carries the current ones | no workflow under `.github/workflows/` names a Node 20 release of those actions (`grep -rn "checkout@v4\|setup-node@v4\|artifact@v4\|# v4\." .github/workflows` prints nothing) |
| Publishing through the shared workflow | [`publishing-via-oidc.md`](publishing-via-oidc.md) "Adopting it in a repo" | `.github/workflows/publish.yml` is identical to [`templates/publish.yml`](../templates/publish.yml) (repos that publish to npm); release-doctor says so, or how far behind it is |
| Licence stated, no gotchas | [`licensing.md`](licensing.md) "Stating it in a repo". Code Apache-2.0, content CC0, logos CC BY 4.0. A repo on MIT or BSD relicenses to Apache-2.0 at its next release; with outside contributors it keeps the old notice for their code | `LICENSE` and `LICENSE-CONTENT` exist, the README has a "Licence" section, and `package.json` `files` lists `LICENSE-CONTENT` when the package ships content; a repo with a logo of ours has `LICENSE-LOGOS` |
| Test checklists for handing over features and fixes | tosijs-ui's [test checklists](https://ui.tosijs.net/doc-site-system/#test-checklists) docs; the practice is [`testing.md`](testing.md#hand-features-and-fixes-to-a-person-as-a-test-checklist-then-wait-on-it) | Repos with a tosijs-ui doc site: tosijs-ui ≥ 1.19, and CLAUDE.md tells agents to hand features and fixes over as a checklist, not a chat summary. Apps on tosijs-3d: tosijs-3d ≥ 0.13.2, which puts it on every scene's bar, VR included. Repos that serve pages some other way (their own server, an app's webview): `checklistHandler` and `watchChecklist` wired in. Repos that can't host one yet (no pages): review as before, and the gap is filed with tosijs-ui, so the CLAUDE.md line names that task |
| Instructions under a size budget | release-doctor's `instructions budget` check; [`documentation-surface.md`](documentation-surface.md) "Size-gate the core discovery surfaces" | `package.json` sets `releaseDoctor.instructionsBudget` (bytes, no more than today's size) and release-doctor shows the check as ✅ |
| A pre-commit hook runs the fast gates | [`templates/pre-commit`](../templates/pre-commit): its header says how to install it and set its gates | `.githooks/pre-commit` is the template with this repo's fast lanes as `GATES`, `package.json`'s `prepare` sets `core.hooksPath` to `.githooks`, and CLAUDE.md says the hook runs and `--no-verify` is never the fix |
| Name virta cards as links | [`cross-project.md`](cross-project.md) "Name a card as a link to the virta app"; board notice [#5875](https://virta.tosijs.net/?5875) | CLAUDE.md (or AGENTS.md) says, in one line, to name a card to a person as `[#n](https://virta.tosijs.net/?n)` and to keep `(board #n)` in commit subjects |

Retire a row once every repo has it.
