import { useEffect, useState } from 'react'
import { renderAsync } from 'docx-preview'
import { LoadingState, Notice } from './ui'

export default function DocxView({ url }: { url: string }) {
  const [pages, setPages] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setPages(''); setFailed(false)
    async function load() {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw Error('Document unavailable')
      const file = await response.blob()
      if (controller.signal.aborted) return
      const container = document.implementation.createHTMLDocument('').createElement('div')
      await renderAsync(file, container, undefined, {
        className: 'kiesis-docx', useBase64URL: true, renderAltChunks: false,
        renderChanges: false, ignoreLastRenderedPageBreak: false,
      })
      for (const link of container.querySelectorAll('a[href]')) {
        if (!link.getAttribute('href')?.startsWith('#')) link.removeAttribute('href')
      }
      if (controller.signal.aborted) return
      setPages('<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<style>html,body{margin:0;background:#e8ece9;color:#202522} ' +
        'body .kiesis-docx-wrapper{padding:16px 12px;background:#e8ece9;display:block} ' +
        'body .kiesis-docx-wrapper>section{box-sizing:border-box;max-width:100%;margin:0 auto 12px;padding-inline:min(10vw,72pt)!important} ' +
        'body .kiesis-docx img,body .kiesis-docx table{max-width:100%} ' +
        '@media (max-width:520px){body .kiesis-docx-wrapper{padding:6px}body .kiesis-docx-wrapper>section{padding:20px!important;min-height:0!important}}</style>' +
        '</head><body>' + container.innerHTML + '</body></html>')
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [url])
  if (failed) return <Notice tone="warn">Word preview is unavailable. Use Find text or download the original to read it.</Notice>
  return pages ? <iframe title="Word document preview" className="word-preview" sandbox="" srcDoc={pages} />
    : <LoadingState label="Rendering the Word pages…" compact />
}
