import { useCallback, useEffect, useState } from 'react'

import App from './App'
import EntryApp from './entry/EntryApp'

const ENTRY_HASH = '#/add'

/**
 * Hash routing, deliberately without a router dependency. Two views and a
 * static host is not enough to justify react-router, and a hash route survives
 * a refresh on Netlify without touching the redirect rules.
 */
export default function Root() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const exit = useCallback(() => {
    window.location.hash = ''
  }, [])

  if (hash.startsWith(ENTRY_HASH)) return <EntryApp onExit={exit} />
  return <App />
}
