import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import '@fontsource/lexend/latin-400.css'
import '@fontsource/lexend/latin-500.css'
import '@fontsource/lexend/latin-600.css'
import '@fontsource/lexend/latin-700.css'
import './styles.css'
import { api } from './api'
import { App } from './workspace'
import { LoadingState } from './ui'
import { Welcome } from './welcome'

const root = createRoot(document.getElementById('root')!)
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 3000, retry: 1 } } })
function Entry() {
  const [hash, setHash] = useState(location.hash)
  const welcome = hash === '' || hash === '#welcome'
  const session = useQuery({ queryKey: ['session'], queryFn: () => api('/session'), enabled: !welcome, staleTime: Infinity })
  useEffect(() => {
    const sync = () => setHash(location.hash)
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('kiesis-theme') === 'dark' ? 'dark' : 'light'
    window.scrollTo(0, 0)
  }, [welcome])
  if (welcome) return <Welcome />
  if (session.isPending) return <main className="startup"><LoadingState label="Opening KIESIS…" /></main>
  if (session.isError) return <main className="startup"><h1>KIESIS</h1><p>{session.error.message}</p>
    <button className="btn" onClick={() => void session.refetch()}>Reconnect</button></main>
  return <App />
}

root.render(<QueryClientProvider client={client}><Entry /></QueryClientProvider>)
