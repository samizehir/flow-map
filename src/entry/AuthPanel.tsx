import { useState, type FormEvent } from 'react'

import type { AuthState } from '../lib/useAuth'

export interface AuthPanelProps {
  auth: AuthState
  /** Shown above the form to explain why signing in is being asked for. */
  reason?: string
}

/** Email and password sign-in. Kept deliberately small — it is a gate, not a
 *  destination. */
export default function AuthPanel({ auth, reason }: AuthPanelProps) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      if (mode === 'in') {
        await auth.signIn(email.trim(), password)
      } else {
        const note = await auth.signUp(email.trim(), password, displayName.trim())
        setMessage(note ?? 'Account created.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="auth" onSubmit={onSubmit}>
      <h3 className="auth__title">{mode === 'in' ? 'Sign in' : 'Create an account'}</h3>
      {reason && <p className="auth__reason">{reason}</p>}

      {mode === 'up' && (
        <label className="fld">
          <span className="fld__label">Display name</span>
          <input
            className="fld__input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            autoComplete="name"
            required
          />
        </label>
      )}

      <label className="fld">
        <span className="fld__label">Email</span>
        <input
          className="fld__input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </label>

      <label className="fld">
        <span className="fld__label">Password</span>
        <input
          className="fld__input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          minLength={8}
          required
        />
      </label>

      <div className="auth__actions">
        <button className="btn btn--primary" type="submit" disabled={busy}>
          {busy ? 'Working…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setMode(mode === 'in' ? 'up' : 'in')
            setError(null)
            setMessage(null)
          }}
        >
          {mode === 'in' ? 'Need an account?' : 'Already have one?'}
        </button>
      </div>

      {message && <div className="entry__status">{message}</div>}
      {error && <div className="fld__error">{error}</div>}
    </form>
  )
}
