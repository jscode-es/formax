import { Box } from 'lucide-react'
import { Icon } from '@kivora/nextjs'
import type { LibraryAsset } from '@/library/types'

/** Real thumbnail when available, otherwise a tinted placeholder. */
export function AssetThumbnail({ asset, large }: { asset: LibraryAsset; large?: boolean }) {
  if (asset.thumbnail) {
    // eslint-disable-next-line @next/next/no-img-element -- local app:// / data URLs, no next/image optimisation
    return <img className="asset-thumb" src={asset.thumbnail} alt="" draggable={false} />
  }
  const tint = asset.tint ?? '#8b8fff'
  return (
    <div
      className="asset-thumb placeholder"
      style={{ background: `radial-gradient(circle at 50% 40%, ${tint}55 0%, ${tint}18 45%, transparent 75%), var(--surface)` }}
    >
      <Icon icon={Box} size={large ? 56 : 28} strokeWidth={1.2} style={{ color: tint }} />
    </div>
  )
}
