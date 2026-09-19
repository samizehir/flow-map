import { createRoot } from 'react-dom/client'

import 'leaflet/dist/leaflet.css'
import './index.css'

import Root from './Root'

const container = document.getElementById('root')
if (!container) throw new Error('Root element #root not found in index.html')

// Deliberately not wrapped in <StrictMode>. Its development-only double
// mount/unmount cycle is a long-standing source of "Map container is already
// initialized" errors with react-leaflet, and that failure only shows up in dev
// where it is pure noise. The layer code in FlowMap cleans up properly on
// unmount either way, so re-enabling StrictMode is a one-line change if you
// want the extra checks.
createRoot(container).render(<Root />)
