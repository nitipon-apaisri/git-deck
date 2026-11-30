import * as AvatarPrimitive from '@radix-ui/react-avatar'
import { cn } from '@/lib/cn'
import { identiconCells } from '../../lib/commitAvatar'
import { avatarIndex, initialsOf } from '../../lib/format'

interface AvatarProps {
  /** Image URL. When it is missing or fails to load, coloured initials show instead. */
  src?: string
  name: string
  /** Commit authors: with no image, a pattern made from this (their email) shows instead of initials. */
  seed?: string
  size?: 18 | 24 | 28 | 32 | 56
}

const SIZES = {
  18: 'size-4.5 text-[8px]',
  24: 'size-6 text-[10px]',
  28: 'size-7 text-[11px]',
  32: 'size-8 text-[12px]',
  56: 'size-14 text-[18px]'
} as const
const TONES = ['bg-(--avatar-1)', 'bg-(--avatar-2)', 'bg-(--avatar-3)', 'bg-(--avatar-4)'] as const

/** shadcn's avatar on Radix: the image, or coloured initials until it loads or when it fails. */
export function Avatar({ src, name, seed, size = 28 }: AvatarProps) {
  const tone = TONES[Math.max(0, Math.min(3, Number(avatarIndex(seed || name)) - 1))]
  return (
    <AvatarPrimitive.Root
      className={cn(
        'inline-grid flex-none place-items-center overflow-hidden rounded-full font-semibold text-(--avatar-ink)',
        SIZES[size],
        tone
      )}
    >
      {src ? <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback aria-hidden="true" className={seed ? 'size-full' : undefined}>
        {seed ? <Identicon seed={seed} /> : initialsOf(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  )
}

/** The pattern in the avatar's ink colour on its tone; one stable picture per author. */
function Identicon({ seed }: { seed: string }) {
  return (
    <svg viewBox="-1 -1 7 7" className="size-full fill-(--avatar-ink)" aria-hidden="true">
      {identiconCells(seed).map((on, i) =>
        on ? <rect key={i} x={i % 5} y={Math.floor(i / 5)} width="1" height="1" /> : null
      )}
    </svg>
  )
}
