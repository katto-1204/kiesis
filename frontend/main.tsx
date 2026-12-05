import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@fontsource/lexend/latin-400.css'
import '@fontsource/lexend/latin-500.css'
import '@fontsource/lexend/latin-600.css'
import '@fontsource/lexend/latin-700.css'
import './styles.css'
import { api } from './api'
import { App } from './workspace'
import { LoadingState } from './ui'

const root = createRoot(document.getElementById('root')!)
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 3000, retry: 1 } } })
root.render(<main className="startup"><LoadingState label="Opening KIESIS…" /></main>)
api('/session').then(() => {
  root.render(<QueryClientProvider client={client}><App /></QueryClientProvider>)
}).catch((error: Error) => {
  root.render(<main className="startup"><h1>KIESIS</h1><p>{error.message}</p><button onClick={() => location.reload()}>Reconnect</button></main>)
})
