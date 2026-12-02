Buttons trigger actions; use one primary button per screen and ghost buttons for everything else.

**Variants**
- Primary: `primary` fill, `on-primary` text, weight 500. The single affirmative action ("Add account").
- Default: `island-raised` fill with no edge, `text` label. Secondary actions ("Cancel", "Test connection").
- Ghost: no fill, no edge, `accent-text` label. Inline actions beside a field ("Create token").
- Danger ghost (`danger-ghost`): no fill, no edge, `danger-text` label, `danger-bg` on hover. A destructive inline action that is not the main one, such as Drop on a stash row. Use `danger` (filled) for a destructive primary action.
- Conflict sides (`ours`, `theirs`): `ours-bg`/`theirs-bg` fill, `ours-text`/`theirs-text` label, weight 500. Only for picking a side in the conflict editor. The chosen side switches to `ours-solid`/`theirs-solid`: `-text` fill, `window` label, with `aria-pressed`.
- Icon button: 32px square, `radius-md`, `text-muted` glyph that becomes `text` on `hover`. Needs an `aria-label`.

Size is 34px high, 16px side padding, `radius-md`, `body` type. A leading icon is `icon-size-sm` with a 7px gap.

**The consumer provides** the label (sentence case, names the action) and the handler.

**Do**
- Show focus with a 2px `focus-ring` outline offset by 2px.
- Disable with 45% opacity and keep the label.

**Don't**
- Don't put two primary buttons on one screen.
- Don't write "OK" or "Submit".
