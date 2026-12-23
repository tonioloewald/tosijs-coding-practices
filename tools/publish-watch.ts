#!/usr/bin/env bun
// Watches a publish.yml run and asks the owner to approve on npm only when npm can take the
// approval: one card, filed when the stage job's "Ready for approval" step passes, closed when the
// verify job passes. A run that fails before then files nothing; a run that gives up waiting
// leaves the card open with the verify_only command (owner, 2026-12-23: "I get notified before
// it's ready to be signed off... I forget to go back").
//
//   bun <practices>/tools/publish-watch.ts --tag v1.2.3 --project <board project> [--run <id>]
//
// Run it in the background right after `gh workflow run publish.yml -f tag=v1.2.3`; it exits when
// the run does (up to ~6 hours). Without --run it takes the newest publish.yml run.

import { parseArgs } from './args'

interface Step { name: string; status: string; conclusion: string | null }
interface Job { name: string; status: string; conclusion: string | null; steps?: Step[] }
export interface Run { status: string; conclusion: string | null; url?: string; jobs: Job[] }
export type Action = 'wait' | 'file' | 'close' | 'remind' | 'nothing-staged' | 'done'

/** What to do next, given the run's state and whether the owner's card is filed. */
export function decide(run: Run, filed: boolean): Action {
  const job = (prefix: string) => run.jobs.find((j) => j.name.toLowerCase().startsWith(prefix))
  const stage = job('stage')
  const verify = job('verify')
  const ready = stage?.steps?.find((s) => s.name === 'Ready for approval')
  const isReady = ready?.status === 'completed' && ready.conclusion === 'success'
  if (run.status === 'completed') {
    if (run.conclusion === 'success' && verify?.conclusion === 'success') return filed ? 'close' : 'done'
    if (filed || isReady) return 'remind'
    return 'nothing-staged'
  }
  if (!filed && isReady) return 'file'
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
  for (;;) {
    const run: Run = JSON.parse(sh(['gh', 'run', 'view', id, '--json', 'status,conclusion,url,jobs']))
    const action = decide(run, card !== '')
    if (action === 'file') {
      const out = sh(['virta', 'new', `Approve ${spec} on npm`, '--project', project, '--tags', 'owner,kind:owner-action,area:release,status:review', '--body',
        `npm has validated ${spec} and it can be approved now: npmjs.com → ${pkg.name} → Staged Packages → Approve (2FA), https://www.npmjs.com/package/${pkg.name}. The run (${run.url}) verifies it as soon as it's approved and closes this card. It waits about 5½ hours.`])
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
