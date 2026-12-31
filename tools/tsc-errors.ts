/**
 * tsc-errors — sort a consumer typecheck's errors by whose they are. Used by publish-smoke.ts.
 *
 * The smoke test compiles a type-only import of the package with skipLibCheck OFF, so tsc also
 * checks every .d.ts the package's types reach: its peers' too. An error inside ANOTHER
 * package's .d.ts (Babylon 9.40's own WebGPU types, tosijs-3d-ensemble's dry run, 2026-12-28)
 * is not the package's to fix, and failing on it blocks every release that depends on that peer
 * while protecting nobody: a strict consumer gets those errors with or without us. So those are
 * REPORTED (a warning, the run summary) and the package's own errors still fail. Owner,
 * 2026-12-31: reasonable "as long as the issue is reported (at least if it's one of our
 * projects)": one of ours is named as ours, with where to file it.
 *
 * Fail-safe: an error whose file can't be read, or that names no file, counts as the package's
 * own, and so does any output tsc gives without a single parseable error.
 */

export interface SortedErrors {
  /** Errors in the package's own files, the smoke file, or anything unattributable: these fail. */
  own: string[]
  /** Errors entirely inside another package's files, by package name: these are reported. */
  others: Map<string, string[]>
}

const ERROR_LINE = /^(.+?)\(\d+,\d+\): error TS\d+: /

/** The package a path is inside: the name after its LAST `node_modules/` (scoped names whole). */
export function packageOfPath(path: string): string | null {
  const i = path.lastIndexOf('node_modules/')
  if (i < 0) return null
  const parts = path.slice(i + 'node_modules/'.length).split('/')
  if (!parts[0]) return null
  return parts[0].startsWith('@') ? (parts[1] ? `${parts[0]}/${parts[1]}` : null) : parts[0]
}

/**
 * Sort tsc's output (`--pretty false` style: `file(line,col): error TSnnnn: message`, with any
 * continuation lines indented under it). `ownName` is the package under test.
 */
export function sortTscErrors(output: string, ownName: string): SortedErrors {
  const own: string[] = []
  const others = new Map<string, string[]>()
  let current: string[] | null = null
  let parsed = 0
  for (const line of output.split('\n')) {
    if (!line.trim()) continue
    const m = line.match(ERROR_LINE)
    if (!m) {
      // A continuation of the error above, or something unexpected: keep it with the last
      // error, or as the package's own if there is none (fail-safe).
      if (current) current.push(line)
      else own.push(line)
      continue
    }
    parsed++
    const pkg = packageOfPath(m[1]!)
    if (pkg === null || pkg === ownName) {
      own.push(line)
      current = own
    } else {
      const list = others.get(pkg) ?? []
      list.push(line)
      others.set(pkg, list)
      current = list
    }
  }
  if (parsed === 0 && output.trim() && own.length === 0) own.push(output.trim())
  return { own, others }
}

/**
 * One error, reworded for a log line that must NOT read as an error: `file line N: TSnnnn msg`.
 * GitHub's setup-node registers tsc's problem matcher, which turns any log line shaped like
 * `file(l,c): error TSnnnn: msg` into an ERROR annotation, so quoting tsc's own line in a warning
 * made each warning an error on the run too (tosijs-3d-ensemble's dry run 53027272047).
 */
export function plainError(line: string): string {
  const m = line.trim().match(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*?)\.?$/)
  return m ? `${m[1]} line ${m[2]}: ${m[3]} ${m[4]}` : line.trim().replace(/\berror (TS\d+)/g, '$1')
}

/** Whether a package.json `repository` field points at one of our repos (github.com/tonioloewald). */
export function isOurs(repository: unknown): boolean {
  const url =
    typeof repository === 'string'
      ? repository
      : repository && typeof repository === 'object' && typeof (repository as any).url === 'string'
        ? (repository as any).url
        : ''
  return /(^github:|github\.com[/:])tonioloewald\//i.test(url)
}

/** A repository field as a readable `owner/repo` (or the raw text when it isn't GitHub). */
export function repoName(repository: unknown): string {
  const url =
    typeof repository === 'string'
      ? repository
      : repository && typeof repository === 'object' && typeof (repository as any).url === 'string'
        ? (repository as any).url
        : ''
  const m = url.match(/(?:^github:|github\.com[/:])([^/]+\/[^/#]+?)(?:\.git)?(?:[/#].*)?$/i)
  return m ? m[1]! : url || 'no repository field'
}
