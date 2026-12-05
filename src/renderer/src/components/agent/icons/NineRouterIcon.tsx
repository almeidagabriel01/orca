import React from 'react'

/** The 9router mark: a rounded tile with a "9" and a routing dot, drawn inline so it works offline. */
export function NineRouterIcon({
  size = 14,
  className
}: {
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={className}
      aria-hidden
      data-nine-router-icon=""
    >
      <rect width="16" height="16" rx="3" fill="currentColor" opacity="0.14" />
      <path
        d="M10.2 5.6a2.2 2.2 0 1 0-2.2 2.3c1 0 2.2-.6 2.2-2.3Zm0 0c0 3-1 5-3.2 5.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}
