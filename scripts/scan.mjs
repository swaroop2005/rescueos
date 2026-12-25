// Screen only the staged revision. Keep any match contents out of the output.
import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4_000_000 })
const names = git('ls-files', '-z').split('\0').filter(Boolean)
for (const file of names) {
  if (
    /\.(?:jsonl|pem|env|zip|crt|dump|local\..+)$|^\.dev\.vars|private-inputs|node_modules/.test(
      file,
    )
  ) {
    console.error('Forbidden file', file)
    process.exitCode = 1
    continue
  }
  if (!/\.(?:md|tsx?|js|mjs|jsonc?|yml|html|sql|css|sh)$/.test(file)) continue
  const content = git('show', ':' + file)
  if (
    /gsk_[A-Za-z0-9]{20,}|github_pat_[\w]{15,}|gh[psoru]_[A-Za-z0-9]{25,}|postgres(?:ql)?:\/\/[^/\s]*:[^@\s]+@|BEGIN (?:RSA )?PRIVATE KEY|\/home\/[a-z].+\/private-inputs|api_key['"]?\s*:\s*['"][^'"\s]{22,}/i.test(
      content,
    )
  ) {
    console.error('Check for secrets in', file)
    process.exitCode = 1
  }
}
if (!process.exitCode) console.log('No flagged files or credential patterns in the git index.')
