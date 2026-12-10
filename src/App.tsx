import CreateCard from './pages/CreateCard'
import Home from './pages/Home'
import Panel from './pages/Panel'
import ScanPage from './pages/ScanPage'
import { usePath } from './lib/router'
import { isConfigured } from './lib/supabase'

export default function App() {
  const path = usePath()
  const scan = path.match(/^\/e\/([a-z0-9]+)\/?$/i)

  let page
  if (scan) page = <ScanPage slug={scan[1]} />
  else if (path === '/crear') page = <CreateCard />
  else if (path === '/panel') page = <Panel />
  else page = <Home />

  return (
    <>
      {!isConfigured && (
        <div className="config-warning">⚠️ Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env</div>
      )}
      {page}
    </>
  )
}
