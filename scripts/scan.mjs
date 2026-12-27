// Screen only the staged revision. Keep any match contents out of the output.
import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4_000_000 })
const names = git('ls-files', '-z').split('\0').filter(Boolean)
// Only two public flags can have values in the committed example.
// Any future variable must be blank until it is explicitly reviewed.
function safeExample(content) {
  return content.split(/\r?\n/).every((line) => {
    const value = line.trim()
    return (
      !value ||
      value.startsWith('#') ||
      /^[A-Z][A-Z0-9_]*=$/.test(value) ||
      /^EVAL_ENABLED=(?:true|false)$/.test(value) ||
      /^SYNTHETIC_WRITES=[01]$/.test(value)
    )
  })
}

for (const file of names) {
  const example = file === '.env.example'
  if (
    !example &&
    /\.(?:jsonl|pem|env|zip|crt|dump|secret|local\..+)$|(?:^|\/)(?:\.env|\.dev\.vars)(?:\.|$)|private-inputs|node_modules/i.test(
      file,
    )
  ) {
    console.error('Forbidden file', file)
    process.exitCode = 1
    continue
  }
  if (!example && !/\.(?:md|tsx?|js|mjs|jsonc?|ya?ml|html|svg|txt|sql|css|sh)$/.test(file)) continue
  const content = git('show', ':' + file)
  if (
    (example && !safeExample(content)) ||
    /\btms_[a-f0-9]{36}\b|gsk_[A-Za-z0-9]{20,}|github_pat_[\w]{15,}|gh[psoru]_[A-Za-z0-9]{25,}|postgres(?:ql)?:\/\/[^/\s]*:[^@\s]+@|BEGIN (?:RSA )?PRIVATE KEY|\/home\/[a-z].+\/private-inputs|api_key['"]?\s*:\s*['"][^'"\s]{22,}/i.test(
      content,
    )
  ) {
    console.error('Check for secrets in', file)
    process.exitCode = 1
  }
}
if (!process.exitCode) console.log('No flagged files or credential patterns in the git index.')
