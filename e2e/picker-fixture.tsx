import { createRoot } from 'react-dom/client'
import '../src/style.css'
import { FilePicker } from '../src/picker/FilePicker'
import { createPickerSource } from '../src/picker/source'

// Vite test entry only. No app route or repository registration is involved.
const params = new URLSearchParams(location.search)
const source = createPickerSource('local', undefined, [params.get('parent')!])
const root = createRoot(document.getElementById('root')!)
root.render(
  <FilePicker
    mode={params.get('mode') === 'file' ? 'file' : 'folder'}
    source={source}
    onConfirm={async ({ kind, name, handle }) => {
      root.render(<output>{handle && kind + ' ' + name}</output>)
    }}
    onCancel={() => root.render(<output>Cancelled</output>)}
  />,
)
