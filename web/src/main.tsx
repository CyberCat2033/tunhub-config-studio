import { createRoot } from 'react-dom/client'
import { presets } from '@/core/presets'

createRoot(document.getElementById('root')!).render(
  <main>
    <h1>TunHub Config Studio</h1>
    <h2>{presets.daily.name}</h2>
    <pre>{presets.daily.yaml}</pre>
  </main>,
)
