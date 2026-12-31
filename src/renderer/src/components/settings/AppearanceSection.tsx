import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { APP_ICONS, DEFAULT_APP_ICON, type AppIconId } from '@shared/appIcon'
import { ACCENTS, defaultAccent, type Accent } from '../../lib/accent'
import { FONTS, type FontId } from '../../lib/font'
import { errorMessage } from '../../lib/errors'
import type { ThemeSetting } from '../../lib/theme'
import { useAccent, useFont } from '../../state/appearance'
import { Icon } from '../ui'
import { ThemePreview } from './ThemePreview'
import { cn } from '@/lib/cn'
import ember from '../../../../../build/icons/ember.png'
import honey from '../../../../../build/icons/honey.png'
import lantern from '../../../../../build/icons/lantern.png'
import night from '../../../../../build/icons/night.png'
import sun from '../../../../../build/icons/sun.png'
import sunset from '../../../../../build/icons/sunset.png'

const ICON_SRC: Record<AppIconId, string> = {
  ember,
  honey,
  lantern,
  night,
  sun,
  sunset
}

// Shared by the pickers: a section, its title and hint, and a selectable card.
const STACK = 'flex flex-col gap-6'
const BLOCK = 'flex flex-col gap-1.5'
const LABEL = 'm-0 text-[13px] leading-4.5 font-semibold'
const HINT = 'mt-0 mb-2 text-[12px] leading-4 text-muted-foreground'
const GROUP = 'grid gap-2'
const CARD =
  'relative flex cursor-pointer flex-col gap-2 rounded-lg border-0 bg-secondary p-2 text-left text-foreground transition-colors duration-(--motion-fast) ease-(--ease-out) hover:bg-accent aria-checked:bg-(--selection) aria-checked:hover:bg-(--selection)'

const THEME_LABELS: Record<ThemeSetting, { title: string; sub: string }> = {
  system: { title: 'System', sub: 'Follows your OS' },
  light: { title: 'Light', sub: 'Always light' },
  warm: { title: 'Warm', sub: 'Soft sand tones' },
  dark: { title: 'Dark', sub: 'Always dark' }
}
const THEME_ORDER: readonly ThemeSetting[] = ['system', 'light', 'dark', 'warm']

/** Arrow keys move the choice and the focus, like a native radio group. */
function useRadioKeys<T extends string>(values: readonly T[], value: T, onChange: (v: T) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  return {
    ref: (index: number) => (node: HTMLButtonElement | null) => {
      refs.current[index] = node
    },
    onKeyDown(event: KeyboardEvent, index: number): void {
      const step = /^Arrow(Right|Down)$/.test(event.key)
        ? 1
        : /^Arrow(Left|Up)$/.test(event.key)
          ? -1
          : 0
      if (step === 0) return
      event.preventDefault()
      const next = (index + step + values.length) % values.length
      onChange(values[next])
      refs.current[next]?.focus()
    },
    tab: (v: T) => (v === value ? 0 : -1)
  }
}

interface AppearanceSectionProps {
  theme: ThemeSetting
  onThemeChange: (next: ThemeSetting) => void
}

export function AppearanceSection({ theme, onThemeChange }: AppearanceSectionProps) {
  const { accent: chosen, theme: shown, setAccent } = useAccent()
  const accent = chosen ?? defaultAccent(shown)
  const { font, setFont } = useFont()
  const themeKeys = useRadioKeys<ThemeSetting>(THEME_ORDER, theme, onThemeChange)
  const accentIds = ACCENTS.map((a) => a.id)
  const accentKeys = useRadioKeys<Accent>(accentIds, accent, setAccent)
  const fontIds = FONTS.map((f) => f.id)
  const fontKeys = useRadioKeys<FontId>(fontIds, font, setFont)
  const [appIcon, setAppIcon] = useState<AppIconId>(DEFAULT_APP_ICON)
  const [iconError, setIconError] = useState<string | null>(null)
  const iconKeys = useRadioKeys<AppIconId>(
    APP_ICONS.map((i) => i.id),
    appIcon,
    (id) => void chooseIcon(id)
  )
  useEffect(() => {
    window.api.appIcon.get().then(setAppIcon, (err: unknown) => setIconError(errorMessage(err)))
  }, [])

  async function chooseIcon(id: AppIconId): Promise<void> {
    setIconError(null)
    try {
      await window.api.appIcon.set(id)
      setAppIcon(id)
    } catch (err) {
      setIconError(errorMessage(err))
    }
  }

  return (
    <div className={STACK}>
      <section className={BLOCK} aria-labelledby="set-theme">
        <h3 id="set-theme" className={LABEL}>
          Theme
        </h3>
        <p className={HINT}>System follows your OS appearance.</p>
        <div role="radiogroup" aria-labelledby="set-theme" className={cn(GROUP, 'grid-cols-4')}>
          {THEME_ORDER.map((value, index) => (
            <button
              key={value}
              ref={themeKeys.ref(index)}
              type="button"
              role="radio"
              aria-checked={value === theme}
              tabIndex={themeKeys.tab(value)}
              className={CARD}
              onClick={() => onThemeChange(value)}
              onKeyDown={(e) => themeKeys.onKeyDown(e, index)}
            >
              <ThemePreview setting={value} />
              <span>
                <span className="font-medium">{THEME_LABELS[value].title}</span>
              </span>
              {value === theme ? <CardCheck /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className={BLOCK} aria-labelledby="set-accent">
        <h3 id="set-accent" className={LABEL}>
          Accent colour ({shown})
        </h3>
        <p className={HINT}>Used for the primary button and selection. Each theme keeps its own.</p>
        <div role="radiogroup" aria-labelledby="set-accent" className="flex items-center gap-3">
          {ACCENTS.map((a, index) => (
            <button
              key={a.id}
              ref={accentKeys.ref(index)}
              type="button"
              role="radio"
              aria-label={a.label}
              title={a.label}
              aria-checked={a.id === accent}
              tabIndex={accentKeys.tab(a.id)}
              className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-primary-foreground"
              onClick={() => setAccent(a.id)}
              onKeyDown={(e) => accentKeys.onKeyDown(e, index)}
            >
              <AccentDot id={a.id} checked={a.id === accent} />
            </button>
          ))}
          <span className="ml-1.5 text-muted-foreground" aria-hidden="true">
            {ACCENTS.find((a) => a.id === accent)?.label}
          </span>
        </div>
      </section>

      <section className={BLOCK} aria-labelledby="set-font">
        <h3 id="set-font" className={LABEL}>
          Font family
        </h3>
        <p className={HINT}>Applies to the whole app. Code and hashes stay monospaced.</p>
        <div role="radiogroup" aria-labelledby="set-font" className={cn(GROUP, 'grid-cols-2')}>
          {FONTS.map((f, index) => (
            <button
              key={f.id}
              ref={fontKeys.ref(index)}
              type="button"
              role="radio"
              aria-checked={f.id === font}
              tabIndex={fontKeys.tab(f.id)}
              className={CARD}
              onClick={() => setFont(f.id)}
              onKeyDown={(e) => fontKeys.onKeyDown(e, index)}
            >
              <span className="font-medium" style={{ fontFamily: f.family }}>
                {f.label}
              </span>
              <span className="text-[12px] text-muted-foreground" style={{ fontFamily: f.family }}>
                The quick brown fox jumps over the lazy dog
              </span>
              {f.id === font ? <CardCheck /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className={BLOCK} aria-labelledby="set-icon">
        <h3 id="set-icon" className={LABEL}>
          App icon
        </h3>
        <p className={HINT}>
          Changes the Dock and window icon while GitDeck runs. The icon in Finder stays the same.
        </p>
        <div role="radiogroup" aria-labelledby="set-icon" className={cn(GROUP, 'grid-cols-3')}>
          {APP_ICONS.map((icon, index) => (
            <button
              key={icon.id}
              ref={iconKeys.ref(index)}
              type="button"
              role="radio"
              aria-checked={icon.id === appIcon}
              tabIndex={iconKeys.tab(icon.id)}
              className={cn(CARD, 'items-center')}
              onClick={() => void chooseIcon(icon.id)}
              onKeyDown={(e) => iconKeys.onKeyDown(e, index)}
            >
              <img className="size-12" src={ICON_SRC[icon.id]} alt="" aria-hidden="true" />
              <span className="font-medium">{icon.label}</span>
              {icon.id === appIcon ? <CardCheck /> : null}
            </button>
          ))}
        </div>
        {iconError ? (
          <p role="alert" className="m-0 text-[12px] text-destructive">
            {iconError}
          </p>
        ) : null}
      </section>
    </div>
  )
}

/** Marks the chosen card with more than its fill, which is faint in the light themes. */
function CardCheck() {
  return (
    <span className="absolute right-2 bottom-2 text-(--accent-text)" aria-hidden="true">
      <Icon name="check" size="sm" />
    </span>
  )
}

/** Shows that accent in the current theme: `appearance.css` also matches `data-accent-dot`. */
function AccentDot({ id, checked }: { id: Accent; checked: boolean }) {
  return (
    <span
      className="grid size-7 place-items-center rounded-full bg-(--primary)"
      data-accent-dot={id}
      aria-hidden="true"
    >
      {checked ? <Icon name="check" size="sm" /> : null}
    </span>
  )
}
