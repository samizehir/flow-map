import { memo } from 'react'

/** Minimal top bar. The map viewport sits below it rather than under it. */
function Header() {
  return (
    <header className="app-header">
      <svg
        className="app-header__mark"
        width="22"
        height="22"
        viewBox="0 0 32 32"
        aria-hidden="true"
      >
        <path
          d="M3 23C9 23 9 9 16 9s7 10 12 10"
          fill="none"
          stroke="#378ADD"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path d="M24 13l6 5.5-6 5.5z" fill="#D85A30" />
      </svg>

      <h1 className="app-header__title">Flow Map</h1>
      <span className="app-header__subtitle">Natural resource flows</span>
      <div className="app-header__spacer" />
      <a className="app-header__link" href="#/add">
        + Add flow
      </a>
    </header>
  )
}

export default memo(Header)
