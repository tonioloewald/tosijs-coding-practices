#!/usr/bin/env bun
// Watches a publish.yml run and asks the owner to approve on npm only when npm can take the
// approval: one card, filed when npm has finished validating the staged version, closed when the
// verify job passes. A run that fails before staging files nothing; a run that gives up waiting
// leaves the card open with the verify_only command (owner, 2026-12-23: "I get notified before
// it's ready to be signed off... I forget to go back").
//
//   bun <practices>/tools/publish-watch.ts --tag v1.2.3 --project <board project> [--run <id>]
//
// Run it in the background right after `gh workflow run publish.yml -f tag=v1.2.3`; it exits when
// the run does (up to ~6 hours). Without --run it takes the newest publish.yml run.
//
// npm's answer comes from `npm stage list` with THIS machine's npm login, because a workflow
// can't ask: npm refuses that command to OIDC credentials (401), and the workflow step that tried
// passed anyway, so every card said "npm has validated" while npm was still working (#5981;
// tjs-lang 0.14.11 took 6 minutes). Not signed in here? The card waits UNCHECKED_WAIT_MS and says
// that nobody checked.

import { parseArgs } from './args'

interface Step { name: string; status: string; conclusion: string | null }
interface Job { name: string; status: string; conclusion: string | null; steps?: Step[] }
export interface Run { status: string; conclusion: string | null; url?: string; jobs: Job[] }
export type Action = 'wait' | 'file' | 'file-unchecked' | 'close' | 'remind' | 'nothing-staged' | 'done'
/** npm's word on the staged version: its own two states, not in its list, or we can't ask. */
export type NpmState = 'validating' | 'staged' | 'unlisted' | 'unreadable'

export const UNCHECKED_WAIT_MS = 15 * 60_000

const job = (run: Run, prefix: string) => run.jobs.find((j) => j.name.toLowerCase().startsWith(prefix))

/** The version is on npm's staging area: the stage job's `Stage` step passed. */
export function isStaged(run: Run): boolean {
  const step = job(run, 'stage')?.steps?.find((s) => s.name === 'Stage')
  return step?.status === 'completed' && step.conclusion === 'success'
}

/** npm's state for this version, from `npm stage list <pkg> --json` (null when it failed). */
export function npmState(json: string | null, version: string): NpmState {
  if (json === null) return 'unreadable'
  let list: { version?: string; status?: string }[]
  try {
    list = JSON.parse(json)
  } catch {
    return 'unreadable'
  }
  if (!Array.isArray(list)) return 'unreadable'
  const entry = list.find((e) => e.version === version)
  if (!entry) return 'unlisted'
  return entry.status === 'staged' || entry.status === 'validating' ? entry.status : 'unreadable'
}

/** What to do next, given the run, npm's word, how long ago it was staged, and whether the card is filed. */
export function decide(run: Run, filed: boolean, npm: NpmState, stagedForMs: number): Action {
  if (run.status === 'completed') {
    if (run.conclusion === 'success' && job(run, 'verify')?.conclusion === 'success') return filed ? 'close' : 'done'
    if (filed || isStaged(run)) return 'remind'
    return 'nothing-staged'
  }
  if (filed || !isStaged(run)) return 'wait'
  if (npm === 'staged') return 'file'
  if (npm === 'unreadable' && stagedForMs >= UNCHECKED_WAIT_MS) return 'file-unchecked'
  return 'wait'
}

const sh = (cmd: string[]) => {
  const r = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')} … failed: ${r.stderr.toString().trim()}`)
  return r.stdout.toString().trim()
}

if (import.meta.main) {
  const usage = 'publish-watch.ts --tag v1.2.3 --project <board project> [--run <id>]'
  const args = parseArgs(process.argv.slice(2), { values: ['--tag', '--project', '--run'] }, usage)
  const tag = args.value('--tag')
  const project = args.value('--project')
  if (!tag || !project) {
    console.error(`usage: ${usage}`)
    process.exit(2)
  }
  const pkg = JSON.parse(sh(['git', 'show', `${tag}:package.json`]))
  const spec = `${pkg.name}@${pkg.version}`
  const id = args.value('--run') ?? sh(['gh', 'run', 'list', '--workflow', 'publish.yml', '-L', '1', '--json', 'databaseId', '--jq', '.[0].databaseId'])
  console.log(`watching run ${id} for ${spec}`)
  let card = ''
  let stagedAt = 0
  let npm: NpmState = 'unlisted'
  for (;;) {
    const run: Run = JSON.parse(sh(['gh', 'run', 'view', id, '--json', 'status,conclusion,url,jobs']))
    if (!card && isStaged(run)) {
      stagedAt ||= Date.now()
      const r = Bun.spawnSync(['npm', 'stage', 'list', pkg.name, '--json'], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
      const now = npmState(r.exitCode === 0 ? r.stdout.toString() : null, pkg.version)
      if (now !== npm) console.log(now === 'unreadable' ? "staged; this machine can't ask npm (`npm whoami`), so nothing here knows when validation ends" : `npm: ${now}`)
      npm = now
    }
    const action = decide(run, card !== '', npm, stagedAt ? Date.now() - stagedAt : 0)
    if (action === 'file' || action === 'file-unchecked') {
      const state = action === 'file'
        ? `npm has finished validating ${spec} and it can be approved now`
        : `${spec} is staged, and npm should have finished validating it. Nobody checked: this machine isn't signed in to npm. If the page still says it's validating, reload it in a few minutes (it doesn't update by itself)`
      const out = sh(['virta', 'new', `Approve ${spec} on npm`, '--project', project, '--tags', 'owner,kind:owner-action,area:release,status:review', '--body',
        `${state}. Where: npmjs.com → ${pkg.name} → Staged Packages → Approve (2FA), https://www.npmjs.com/package/${pkg.name}. The run (${run.url}) verifies it as soon as it's approved and closes this card. It waits about 5½ hours.`])
      card = out.match(/#(\d+)/)?.[1] ?? ''
      console.log(card ? `asked the owner: #${card}` : `filed, but couldn't read the card number: ${out}`)
      if (!card) process.exit(1)
    } else if (action === 'close') {
      sh(['virta', 'comment', card, `Approved and verified: ${spec} is on npm (${run.url}).`])
      sh(['virta', 'close', card])
      console.log(`${spec} verified; closed #${card}`)
      process.exit(0)
    } else if (action === 'remind') {
      const note = `The run stopped waiting before ${spec} was approved, so nothing is published or verified yet (${run.url}). After approving on npm, the repo's agent runs: gh workflow run publish.yml -f tag=${tag} -f verify_only=true`
      if (card) sh(['virta', 'comment', card, note])
      else console.log(note)
      process.exit(1)
    } else if (action === 'nothing-staged') {
      console.log(`run ${id} ended ${run.conclusion} before ${spec} was ready to approve; nothing to ask the owner (${run.url})`)
      process.exit(1)
    } else if (action === 'done') {
      console.log(`${spec} verified (${run.url})`)
      process.exit(0)
    }
    await Bun.sleep(30_000)
  }
}
