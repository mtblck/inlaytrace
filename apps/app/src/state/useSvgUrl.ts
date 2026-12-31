import { useEffect, useState } from 'react'

/** An object URL for SVG markup, made while it's shown and revoked after: a look tile's preview as an <img>. */
export function useSvgUrl(svg: string) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!svg) return setUrl('')
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [svg])
  return url
}
