// Is a repo's copy of a template the current one? Repos copy templates/publish.yml verbatim, and
// nothing said when a copy fell behind: on 2026-12-28 six of nine repos had an older version, two
// of them four versions back, and no copy had been edited (board #5843, Simplify #12).

export interface TemplateVersion { rev: string; text: string }
export type CopyState = { state: 'current' } | { state: 'behind'; rev: string; by: number } | { state: 'edited' }

/** `versions` newest first. */
export function copyState(copy: string, versions: TemplateVersion[]): CopyState {
  const at = versions.findIndex((v) => v.text === copy)
  if (at === 0) return { state: 'current' }
  if (at > 0) return { state: 'behind', rev: versions[at].rev, by: at }
  return { state: 'edited' }
}

/** Every committed version of `path` in the repo at `dir`, newest first; empty when it has no history. */
export function templateVersions(dir: string, path: string): TemplateVersion[] {
  const git = (...args: string[]) => Bun.spawnSync(['git', '-C', dir, ...args], { stdout: 'pipe', stderr: 'pipe' })
  const log = git('log', '--format=%h', '--', path)
  if (log.exitCode !== 0) return []
  return log.stdout.toString().split('\n').filter(Boolean).map((rev) => ({ rev, text: git('show', `${rev}:${path}`).stdout.toString() }))
}
