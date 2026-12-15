import { PROJECT_ICONS, isImageIcon } from '../../../../shared/projects'
import { Icon, isIconName, type IconName } from './Icon'
import { cn } from '@/lib/cn'

// Compile-time check: every built-in project icon id has a drawn glyph.
const _drawn: readonly IconName[] = PROJECT_ICONS
void _drawn

interface ProjectIconProps {
  /** A glyph id, a single emoji or an image data URL, as stored on the project. */
  icon: string
  /** One of the eight palette ids: blue, teal, violet, amber, rose, green, pink, gray, or `primary` for the theme's primary. */
  color: string
  size?: 'lg' | 'md' | 'sm'
}

// `--tile` is the project's palette colour: the glyph, and a 20% wash behind it.
const COLORS: Record<string, string> = {
  blue: '[--tile:var(--proj-blue)]',
  teal: '[--tile:var(--proj-teal)]',
  violet: '[--tile:var(--proj-violet)]',
  amber: '[--tile:var(--proj-amber)]',
  rose: '[--tile:var(--proj-rose)]',
  green: '[--tile:var(--proj-green)]',
  pink: '[--tile:var(--proj-pink)]',
  gray: '[--tile:var(--proj-gray)]',
  primary: '[--tile:var(--primary)]'
}

/** The tile that names a project. Pair it with the name: colour alone never does. */
export function ProjectIcon({ icon, color, size = 'md' }: ProjectIconProps) {
  const isImage = isImageIcon(icon)
  const isEmoji = !isImage && /\p{Extended_Pictographic}/u.test(icon)
  return (
    <span
      className={cn(
        'inline-grid flex-none place-items-center overflow-hidden text-(--tile)',
        COLORS[color] ?? COLORS.gray,
        size === 'lg' && 'size-12 rounded-(--radius-dialog) text-[24px] [&_svg]:size-6.5',
        size === 'md' && 'size-9 rounded-lg',
        size === 'sm' && 'size-7 rounded-md'
      )}
      aria-hidden="true"
    >
      {isImage ? (
        <img
          src={icon}
          alt=""
          className="size-[72%] rounded-[22%] object-cover"
          draggable={false}
        />
      ) : isEmoji ? (
        icon
      ) : (
        <Icon name={isIconName(icon) ? icon : 'folder'} />
      )}
    </span>
  )
}
