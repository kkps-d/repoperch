import { TooltipProvider } from '../src/components/ui/tooltip'
import { createRoot } from 'react-dom/client'
import '../src/styles/features.css'
import '../src/styles/global.css'
import { FilePicker } from '../src/features/picker/FilePicker'
import { createPickerSource } from '../src/features/picker/source'

// Vite test entry only. No app route or repository registration is involved.
const params = new URLSearchParams(location.search)
const source = createPickerSource('local', undefined, [params.get('parent')!])
const root = createRoot(document.getElementById('root')!)
root.render(
  <TooltipProvider>
    <FilePicker
      mode={params.get('mode') === 'file' ? 'file' : 'folder'}
      source={source}
      onConfirm={async ({ kind, name, handle }) => {
        root.render(<output>{handle && kind + ' ' + name}</output>)
      }}
      onCancel={() => root.render(<output>Cancelled</output>)}
    />
  </TooltipProvider>,
)
