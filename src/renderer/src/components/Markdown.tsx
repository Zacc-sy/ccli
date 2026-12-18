import {
  Children,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'

interface MarkdownProps {
  children: string
  className?: string
}

function nodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children)
  return ''
}

function extractLanguage(className: string | undefined): string {
  if (!className) return 'text'
  const match = className.match(/(?:^|\s)language-([A-Za-z0-9_+#.-]+)/)
  return match?.[1] ?? 'text'
}

function isSafeExternalUrl(href: string | undefined): boolean {
  if (!href) return false
  try {
    const parsed = new URL(href)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

function isSafeImageUrl(src: string | undefined): boolean {
  if (!src) return false
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(src)) return true
  try {
    return new URL(src).protocol === 'https:'
  } catch {
    return false
  }
}

function transformMarkdownUrl(url: string): string {
  if (isSafeImageUrl(url) || isSafeExternalUrl(url)) return url
  return ''
}

interface CodeBlockProps {
  code: string
  language: string
  className?: string
  children: ReactNode
}

function CodeBlock({ code, language, className, children }: CodeBlockProps): JSX.Element {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const onCopy = async (): Promise<void> => {
    try {
      await window.ccli.copyText(code)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopyState('idle'), 1800)
  }

  return (
    <div className="code-block">
      <div className="code-block-bar">
        <span className="code-block-language">{language || 'text'}</span>
        <button
          type="button"
          className={`code-copy-button ${copyState === 'copied' ? 'is-copied' : ''}`}
          onClick={() => void onCopy()}
          aria-label={copyState === 'copied' ? '已复制代码' : '复制代码'}
          title={copyState === 'error' ? '复制失败' : copyState === 'copied' ? '已复制' : '复制代码'}
        >
          {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
          <span>{copyState === 'copied' ? '已复制' : copyState === 'error' ? '复制失败' : '复制'}</span>
        </button>
      </div>
      <pre className="code-block-pre">
        <code className={className ?? 'hljs'}>{children}</code>
      </pre>
    </div>
  )
}

const markdownComponents: Components = {
  pre({ children }) {
    const first = Children.toArray(children)[0]
    if (!isValidElement<{ className?: string; children?: ReactNode }>(first)) {
      return <pre>{children}</pre>
    }
    const className = first.props.className
    return (
      <CodeBlock
        code={nodeText(first.props.children).replace(/\n$/, '')}
        language={extractLanguage(className)}
        className={className}
      >
        {first.props.children}
      </CodeBlock>
    )
  },
  code({ className, children, ...props }) {
    return (
      <code className={className ? `inline-code ${className}` : 'inline-code'} {...props}>
        {children}
      </code>
    )
  },
  a({ href, children }) {
    if (!isSafeExternalUrl(href)) {
      return <span className="markdown-link-disabled">{children}</span>
    }
    return (
      <a
        href={href}
        className="markdown-link"
        onClick={(event) => {
          event.preventDefault()
          if (href) void window.ccli.openExternal(href).catch(() => undefined)
        }}
      >
        {children}
      </a>
    )
  },
  img({ src, alt, title }) {
    if (!isSafeImageUrl(typeof src === 'string' ? src : undefined)) {
      return (
        <span className="image-blocked" role="note">
          [图片未加载：{alt || '不支持的图片地址'}]
        </span>
      )
    }
    return (
      <img
        src={src}
        alt={alt ?? ''}
        title={title ?? undefined}
        className="markdown-image"
        loading="lazy"
      />
    )
  },
  table({ children }) {
    return (
      <div className="markdown-table-wrap">
        <table>{children}</table>
      </div>
    )
  }
}

export function Markdown({ children, className = '' }: MarkdownProps): JSX.Element {
  return (
    <div className={`markdown-body ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={markdownComponents}
        urlTransform={transformMarkdownUrl}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}

