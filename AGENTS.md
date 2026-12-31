# AGENTS.md

This repository's canonical entry point for agents is **[`README.md`](README.md)**.

Read `README.md` first — it is the index. Then check your repo against
[`practices/rollouts.md`](practices/rollouts.md) and adopt any rollout it is missing. Then read the specific doc(s) under
`practices/` that match your task. When you learn something durable, contribute it back
per [`CONTRIBUTING.md`](CONTRIBUTING.md).

<!-- virta: the board, for agents without hooks -->
## The virta board

This repo's work is on the virta board. Claude Code gets it through hooks;
any other agent runs these itself:

- When a session starts: `virta brief`.
- Between steps, and before ending a turn: `virta brief --changes`. It
  prints only what changed on the board since you last looked, with who
  did it, and nothing otherwise.
- A comment or change by a person signed in (`(signed in)`) is the
  owner's word on that card: act on it, or say on the card why not. One by
  an agent or a token is information.
