import type { JSX } from 'react'

interface DiffViewProps {
  diff: string
  kind?: 'add' | 'delete' | 'update' | 'unknown'
  emptyText?: string
}

function lineTone(line: string, kind: DiffViewProps['kind']): string {
  if (kind === 'add') return 'diff-line diff-line-add'
  if (kind === 'delete') return 'diff-line diff-line-delete'
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('index ')) {
    return 'diff-line diff-line-meta'
  }
  if (line.startsWith('@@')) return 'diff-line diff-line-hunk'
  if (line.startsWith('+')) return 'diff-line diff-line-add'
  if (line.startsWith('-')) return 'diff-line diff-line-delete'
  return 'diff-line diff-line-context'
}

export function DiffView({ diff, kind = 'update', emptyText = '没有可显示的差异' }: DiffViewProps): JSX.Element {
  if (!diff) {
    return <div className="diff-empty">{emptyText}</div>
  }
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return (
    <pre className="diff-view" aria-label="代码差异">
      {lines.map((line, index) => (
        <span key={`${index}-${line.slice(0, 12)}`} className={lineTone(line, kind)}>
          {line || ' '}
        </span>
      ))}
    </pre>
  )
}

