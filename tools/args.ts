// One flag table per tool. An unknown flag exits 2 and names the nearest known one, so a typo
// can't turn a dry run into a real one or a check into a write: `--dry-run` for `--dry` ran
// weekly-maintenance for real, and `--verfy` made attest attest (board #4699).

export interface ArgSpec {
  /** Flags that take no value, e.g. `--dry`. */
  flags?: string[]
  /** Flags that take a value, as `--base v1.2.0` or `--base=v1.2.0`. */
  values?: string[]
  /** How many positional arguments the tool accepts (default 0). */
  positionals?: number
}

export interface Args {
  has(flag: string): boolean
  value(flag: string): string | undefined
  positionals: string[]
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const next = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = next
    }
  }
  return row[b.length]
}

export function nearest(word: string, known: string[]): string | undefined {
  let best: string | undefined
  let bestScore = Infinity
  for (const k of known) {
    // A known flag that the word starts with (--dry-run → --dry) is the likeliest meaning.
    const score = word.startsWith(k) || k.startsWith(word) ? 0 : distance(word, k)
    if (score < bestScore) [best, bestScore] = [k, score]
  }
  return bestScore <= Math.max(3, Math.floor(word.length / 2)) ? best : undefined
}

/** Parses argv against the spec, or returns the error a tool should exit 2 with. */
export function checkArgs(argv: string[], spec: ArgSpec): { args: Args } | { error: string } {
  const flags = spec.flags ?? []
  const values = spec.values ?? []
  const known = [...flags, ...values]
  const seen = new Set<string>()
  const given = new Map<string, string>()
  const positionals: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const [name, inline] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined]
    if (flags.includes(name)) {
      if (inline !== undefined) return { error: `${name} takes no value` }
      seen.add(name)
    } else if (values.includes(name)) {
      const v = inline ?? argv[++i]
      if (v === undefined || v.startsWith('--')) return { error: `${name} needs a value` }
      given.set(name, v)
    } else {
      const guess = nearest(name, known)
      return { error: `unknown flag ${name}${guess ? ` (did you mean ${guess}?)` : ''}` }
    }
  }
  if (positionals.length > (spec.positionals ?? 0)) return { error: `unexpected argument ${positionals[spec.positionals ?? 0]}` }
  return { args: { has: (f) => seen.has(f), value: (f) => given.get(f), positionals } }
}

/** checkArgs for a tool's main block: prints the error and the usage, and exits 2. */
export function parseArgs(argv: string[], spec: ArgSpec, usage: string): Args {
  const result = checkArgs(argv, spec)
  if ('error' in result) {
    console.error(`${result.error}\nusage: ${usage}`)
    process.exit(2)
  }
  return result.args
}
