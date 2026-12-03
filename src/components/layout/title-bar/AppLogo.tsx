/** ForMax mark: an isometric cube. */
export function AppLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2 21 7v10l-9 5-9-5V7z" fill="var(--accent)" opacity="0.25" />
      <path d="M12 2 21 7l-9 5-9-5z" fill="var(--accent)" />
      <path d="M12 12v10l-9-5V7z" fill="var(--accent)" opacity="0.6" />
    </svg>
  )
}
