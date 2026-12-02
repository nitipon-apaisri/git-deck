import { useEffect } from 'react'
import { shortcutOf, type ShortcutAction } from '../lib/splitLayout'

/** Window-level shortcuts for Split View. Pass a stable handler (`useCallback`). */
export function useShortcuts(onAction: (action: ShortcutAction) => void): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat) return
      const action = shortcutOf(event)
      if (action === null) return
      // In the terminal, Ctrl+B belongs to the shell (and tmux).
      if (action === 'sidebar' && (event.target as Element).closest?.('.xterm')) return
      event.preventDefault()
      onAction(action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onAction])
}
