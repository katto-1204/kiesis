import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { LoadingState, Notice } from './ui'

GlobalWorkerOptions.workerSrc = worker

export default function PdfView({ url, page, zoom }: { url: string; page: number; zoom: number }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [drawing, setDrawing] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    setError(''); setDocument(null)
    const controller = new AbortController()
    let loading: ReturnType<typeof getDocument> | undefined
    let active = true
    async function load() {
      const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal })
      if (!response.ok) throw new Error('PDF request returned ' + response.status)
      const data = new Uint8Array(await response.arrayBuffer())
      if (!active) return
      loading = getDocument({ data, isEvalSupported: false })
      const pdf = await loading.promise
      if (active) setDocument(pdf)
    }
    void load().catch((failure: Error) => {
      if (active) {
        console.warn('KIESIS PDF preview:', failure.message)
        setError('This PDF could not be rendered. Open the original or use extracted text.')
      }
    })
    return () => { active = false; controller.abort(); if (loading) void loading.destroy() }
  }, [url])
  useEffect(() => {
    if (!document) return
    let active = true
    let cancel: (() => void) | undefined
    setDrawing(true)
    document.getPage(page).then(selected => {
      if (!active || !canvas.current) return
      const element = canvas.current
      const viewport = selected.getViewport({ scale: zoom * 1.35 })
      element.width = viewport.width
      element.height = viewport.height
      const context = element.getContext('2d')
      if (!context) throw Error('Canvas unavailable')
      const task = selected.render({ canvasContext: context, viewport })
      cancel = () => task.cancel()
      return task.promise
    }).then(() => {
      if (active) setDrawing(false)
    }).catch(() => {
      if (active) { setDrawing(false); setError('Page preview is unavailable. Use the original PDF to inspect this page.') }
    })
    return () => { active = false; cancel?.() }
  }, [document, page, zoom])
  return <div className="stack">
    {error ? <Notice tone="warn">{error}</Notice> : drawing && <LoadingState label={'Rendering page ' + page + '…'} compact />}
    <div className="pdf-stage" tabIndex={0} aria-label="PDF preview"><canvas aria-label={'PDF page ' + page} ref={canvas} hidden={drawing || !!error}
      style={{ width: 100 * zoom + '%', maxWidth: 51 * zoom + 'rem' }} className="pdf-page" /></div>
  </div>
}
