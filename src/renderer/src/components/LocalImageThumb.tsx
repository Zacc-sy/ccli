import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { JSX } from 'react'
import type { FsReadFileResponse } from '@shared/protocol'

function imageMime(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase()
  if (extension === 'png') return 'image/png'
  if (extension === 'gif') return 'image/gif'
  if (extension === 'webp') return 'image/webp'
  return 'image/jpeg'
}

export function LocalImageThumb({
  path,
  className = ''
}: {
  path: string
  className?: string
}): JSX.Element {
  const [source, setSource] = useState('')

  useEffect(() => {
    let cancelled = false
    void window.ccli
      .rpc<FsReadFileResponse>('fs/readFile', { path })
      .then((response) => {
        if (!cancelled && response?.dataBase64) {
          setSource(`data:${imageMime(path)};base64,${response.dataBase64}`)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [path])

  if (source) {
    return <img src={source} alt="" className={className} />
  }
  return (
    <span className={`local-image-thumb-loading ${className}`} aria-hidden="true">
      <Loader2 size={12} className="spin" />
    </span>
  )
}
