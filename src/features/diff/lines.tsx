// Lightweight highlighting for the TypeScript samples in the fixture adapter.
const tokens =
  /(\/\/.*|'[^']*'|"[^"]*"|\b(?:const|export|interface|return|function|import|from|await|if)\b|\b(?:string|number|Options|Partial)\b|\b\d+\b)/g

export function sourceLine(path: string, text: string) {
  if (!path.endsWith('.ts')) return text
  return text.split(tokens).map((token, index) => {
    if (index % 2 === 0) return token
    let color = 'var(--syntax-keyword)'
    if (token.startsWith('//')) color = 'var(--syntax-comment)'
    else if (/^['"]/.test(token)) color = 'var(--syntax-string)'
    else if (/^\d/.test(token)) color = 'var(--warning-foreground)'
    else if (/^(string|number|Options|Partial)$/.test(token)) color = 'var(--syntax-type)'
    return (
      <span key={index} style={{ color }}>
        {token}
      </span>
    )
  })
}

export function lines(text?: string) {
  if (!text) return []
  const result = text.split(/\r?\n/)
  if (result.at(-1) === '') result.pop()
  return result
}
