import { useState, type ReactNode } from 'react'
import type { Account, AccountInput } from '@shared/types'
import { cn } from '@/lib/cn'
import type { AccountRepos } from '../../lib/workspaceReducer'
import { BrandLogo } from '../ui/BrandLogo'
import { errorMessage } from '../../lib/errors'
import {
  TOKEN_SCOPES,
  hostTileOf,
  hostnameOf,
  presetOf,
  tokenUrl,
  tryNormalize,
  type PresetId
} from '../../lib/presets'
import {
  Badge,
  Button,
  CheckOption,
  ChoiceGroup,
  Dialog,
  Field,
  HostTile,
  Icon,
  IconButton,
  TextInput,
  type Choice
} from '../ui'

interface IntegrationsSectionProps {
  accounts: Account[]
  /** `false` blocks saving a token; `null` while main has not answered yet. */
  secureStorage: boolean | null
  onAdded: (account: Account) => void
  onRemove: (accountId: string) => Promise<void>
  /** Loading and error state of each account's repository list. */
  byAccount: Record<string, AccountRepos>
  /** Re-fetch one account's repositories from the host. */
  onReload: (accountId: string) => void
}

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; text: string }
  | { kind: 'ok'; text: ReactNode }
  | { kind: 'error'; text: string }

// Two columns, grouped by product: GitHub on the left, GitLab on the right, each with its
// self-hosted variant underneath.
const PRESET_ORDER: readonly PresetId[] = ['github', 'gitlab', 'github-enterprise', 'gitlab-self']

const PRESET_CHOICES: readonly Choice<PresetId>[] = PRESET_ORDER.map(presetOf).map((p) => ({
  value: p.id,
  title: p.title,
  sub: p.sub,
  leading: <HostTile tile={p.tile} host={p.host} size={28} brand={p.type} />
}))

/** Only a self-hosted host can use a self-signed certificate. */
const isCustomHost = (baseUrl: string): boolean =>
  !PRESET_ORDER.some((id) => presetOf(id).fixedBaseUrl === baseUrl)

type HostFilter = 'all' | Account['type']

const FILTERS: readonly { id: HostFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'github', label: 'GitHub' },
  { id: 'gitlab', label: 'GitLab' }
]

function scopeList(scopes: readonly string[]): ReactNode {
  return scopes.map((scope, i) => (
    <span key={scope}>
      {i > 0 ? (i === scopes.length - 1 ? ' and ' : ', ') : ''}
      <code>{scope}</code>
    </span>
  ))
}

export function IntegrationsSection({
  accounts,
  secureStorage,
  onAdded,
  onRemove,
  byAccount,
  onReload
}: IntegrationsSectionProps) {
  const [presetId, setPresetId] = useState<PresetId>('github')
  const [label, setLabel] = useState('GitHub')
  const [labelTouched, setLabelTouched] = useState(false)
  const [baseUrlInput, setBaseUrlInput] = useState('')
  const [token, setToken] = useState('')
  const [allowInsecure, setAllowInsecure] = useState(false)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{
    id: string
    label: string
    token: string
    allowInsecure: boolean
  } | null>(null)
  const [editStatus, setEditStatus] = useState<Status>({ kind: 'idle' })
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState<HostFilter>('all')

  const countOf = (id: HostFilter): number =>
    id === 'all' ? accounts.length : accounts.filter((a) => a.type === id).length
  const chips = FILTERS.filter((f) => f.id === 'all' || countOf(f.id) > 0)
  const visible = accounts.filter((a) => filter === 'all' || a.type === filter)

  const preset = presetOf(presetId)
  const baseUrl = preset.fixedBaseUrl ?? tryNormalize(preset.type, baseUrlInput)
  const host = baseUrl ? hostnameOf(baseUrl) : ''
  const customHost = preset.fixedBaseUrl === null
  const busy = status.kind === 'busy'
  const canSubmit = baseUrl !== null && token.trim() !== ''

  function input(): AccountInput {
    return {
      type: preset.type,
      label: label.trim() || host,
      baseUrl: baseUrl ?? '',
      token,
      allowInsecureTls: customHost && allowInsecure
    }
  }

  function choosePreset(id: PresetId): void {
    const next = presetOf(id)
    setPresetId(id)
    if (!labelTouched) setLabel(next.defaultLabel)
    if (next.fixedBaseUrl !== null) setAllowInsecure(false)
    setStatus({ kind: 'idle' })
  }

  async function test(): Promise<void> {
    setStatus({ kind: 'busy', text: 'Testing connection' })
    try {
      const user = await window.api.accounts.test(input())
      setStatus({
        kind: 'ok',
        text: (
          <>
            Connected as <b>{user.username}</b>
          </>
        )
      })
    } catch (err) {
      setStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  async function add(): Promise<void> {
    setStatus({ kind: 'busy', text: 'Adding account' })
    try {
      const account = await window.api.accounts.add(input())
      onAdded(account)
      // A filter that would hide the new account goes back to All.
      if (filter !== 'all' && filter !== account.type) setFilter('all')
      setToken('')
      setStatus({ kind: 'idle' })
      setAdding(false)
    } catch (err) {
      setStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  async function createToken(): Promise<void> {
    if (!baseUrl) return
    try {
      await window.api.openExternal(tokenUrl(preset.type, baseUrl))
    } catch (err) {
      setStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  async function remove(account: Account): Promise<void> {
    setRemoveError(null)
    try {
      await onRemove(account.id)
      setConfirmRemove(null)
    } catch (err) {
      setRemoveError(errorMessage(err))
    }
  }

  async function saveEdit(account: Account): Promise<void> {
    if (!editing) return
    setEditStatus({ kind: 'busy', text: 'Checking the host' })
    try {
      const updated = await window.api.accounts.update(account.id, {
        label: editing.label,
        allowInsecureTls: editing.allowInsecure,
        ...(editing.token.trim() ? { token: editing.token } : {})
      })
      onAdded(updated)
      setEditing(null)
      setEditStatus({ kind: 'ok', text: <>Saved {updated.label}.</> })
    } catch (err) {
      setEditStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  async function testEdit(account: Account): Promise<void> {
    if (!editing) return
    setEditStatus({ kind: 'busy', text: 'Testing connection' })
    try {
      const user = await window.api.accounts.testEdit(account.id, {
        allowInsecureTls: editing.allowInsecure,
        ...(editing.token.trim() ? { token: editing.token } : {})
      })
      setEditStatus({
        kind: 'ok',
        text: (
          <>
            Connected as <b>{user.username}</b>
            {editing.token.trim() ? '' : ' with the saved token'}.
          </>
        )
      })
    } catch (err) {
      setEditStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  async function createTokenFor(account: Account): Promise<void> {
    try {
      await window.api.openExternal(tokenUrl(account.type, account.baseUrl))
    } catch (err) {
      setEditStatus({ kind: 'error', text: errorMessage(err) })
    }
  }

  const edit =
    <T,>(setter: (value: T) => void) =>
    (value: T): void => {
      setter(value)
      setStatus({ kind: 'idle' })
    }

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-muted-foreground">
        Connect GitHub or GitLab with a personal access token, stored encrypted in your OS keychain.
      </p>

      {secureStorage === false ? (
        <p
          className="m-0 flex gap-2 rounded-lg bg-(--warning-bg) px-4 py-2.5 text-(--warning-text) [&_svg]:mt-0.5"
          role="alert"
        >
          <Icon name="alert" size="sm" />
          <span>
            Secure storage is not available on this computer, so a token cannot be saved. You can
            still test a connection.
          </span>
        </p>
      ) : null}

      <section className="flex flex-col gap-2" aria-label="Connected accounts">
        <div className="flex items-center justify-between gap-3">
          <h3 className="m-0 text-[13px] leading-4.5 font-semibold">Connected accounts</h3>
          <Button
            variant="ghost"
            icon="plus"
            onClick={() => {
              setStatus({ kind: 'idle' })
              setAdding(true)
            }}
          >
            Add account
          </Button>
        </div>
        {chips.length > 2 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by host">
            {chips.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-transparent px-3 text-[12px] text-foreground hover:bg-accent aria-pressed:border-transparent aria-pressed:bg-(--selection) aria-pressed:text-(--accent-text)"
                onClick={() => setFilter(f.id)}
              >
                {f.id !== 'all' ? <BrandLogo brand={f.id} /> : null}
                {f.label} {countOf(f.id)}
              </button>
            ))}
          </div>
        ) : null}
        {accounts.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-4 py-6 text-center text-muted-foreground">
            No accounts connected yet.
          </p>
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {visible.map((account) => {
            const { tile, host: kind } = hostTileOf(account.type, account.baseUrl)
            return (
              <li
                key={account.id}
                className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border px-3 py-2"
              >
                <HostTile tile={tile} host={kind} size={28} brand={account.type} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 font-medium">
                    {account.label}
                    {isCustomHost(account.baseUrl) ? <Badge>Self-hosted</Badge> : null}
                  </span>
                  <span className="truncate text-[12px] text-muted-foreground">
                    {account.username} · {account.host}
                  </span>
                  {byAccount[account.id]?.error ? (
                    <span className="text-[12px] text-warning">
                      Could not reload: {byAccount[account.id]?.error}
                    </span>
                  ) : null}
                </span>
                {confirmRemove === account.id ? (
                  <span className="flex gap-2">
                    <Button onClick={() => setConfirmRemove(null)}>Keep</Button>
                    <Button onClick={() => void remove(account)}>Remove account</Button>
                  </span>
                ) : (
                  <>
                    <IconButton
                      label={`Reload repositories of ${account.label}`}
                      icon="refresh"
                      activity={byAccount[account.id]?.loading ? 'busy' : undefined}
                      disabled={byAccount[account.id]?.loading}
                      onClick={() => onReload(account.id)}
                    />
                    <IconButton
                      label={`Edit ${account.label}`}
                      icon="edit"
                      onClick={() => {
                        setEditStatus({ kind: 'idle' })
                        setEditing({
                          id: account.id,
                          label: account.label,
                          token: '',
                          allowInsecure: account.allowInsecureTls
                        })
                      }}
                    />
                    <IconButton
                      label={`Remove ${account.label}`}
                      icon="trash"
                      onClick={() => {
                        setRemoveError(null)
                        setConfirmRemove(account.id)
                      }}
                    />
                  </>
                )}
                {editing?.id === account.id ? (
                  <div className="flex basis-full flex-col gap-3 pt-1">
                    <Field label="Label">
                      {(control) => (
                        <TextInput
                          {...control}
                          data-autofocus
                          value={editing.label}
                          maxLength={60}
                          onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field
                      label="New token (optional)"
                      action={
                        <Button
                          variant="ghost"
                          icon="external"
                          onClick={() => void createTokenFor(account)}
                        >
                          Create token
                        </Button>
                      }
                      hint={
                        <>
                          Leave empty to keep the saved token. Needs the{' '}
                          {scopeList(TOKEN_SCOPES[account.type])} scopes, and must belong to{' '}
                          {account.username}.
                        </>
                      }
                    >
                      {(control) => (
                        <TextInput
                          {...control}
                          type="password"
                          value={editing.token}
                          autoComplete="off"
                          spellCheck={false}
                          onChange={(e) => setEditing({ ...editing, token: e.target.value })}
                        />
                      )}
                    </Field>
                    {isCustomHost(account.baseUrl) ? (
                      <CheckOption
                        label="Allow self-signed certificate for this host"
                        checked={editing.allowInsecure}
                        onChange={(v) => setEditing({ ...editing, allowInsecure: v })}
                        warning={
                          <>
                            Only enable this for hosts you trust. It applies to {account.host} only.
                          </>
                        }
                      />
                    ) : null}
                    <span className="flex justify-end gap-2">
                      <Button
                        disabled={editStatus.kind === 'busy'}
                        onClick={() => void testEdit(account)}
                      >
                        Test connection
                      </Button>
                      <Button onClick={() => setEditing(null)}>Cancel</Button>
                      <Button
                        variant="primary"
                        disabled={editStatus.kind === 'busy'}
                        onClick={() => void saveEdit(account)}
                      >
                        Save
                      </Button>
                    </span>
                  </div>
                ) : null}
                {confirmRemove === account.id ? (
                  <span className="basis-full text-[12px] leading-4 text-muted-foreground">
                    Removes the token, cached repositories and local links of {account.label} from
                    this computer. Your projects stay.
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
        {removeError ? (
          <p className="m-0 flex gap-2 text-[12px] text-destructive" role="alert">
            <Icon name="alert" size="sm" />
            {removeError}
          </p>
        ) : null}
        {editStatus.kind === 'error' || editStatus.kind === 'ok' ? (
          <p
            className={cn(
              'm-0 flex gap-2 text-[12px]',
              editStatus.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'
            )}
            role={editStatus.kind === 'error' ? 'alert' : 'status'}
          >
            {editStatus.text}
          </p>
        ) : null}
      </section>

      {adding ? (
        <Dialog
          title="Add account"
          width={560}
          onClose={() => setAdding(false)}
          actionsStart={
            <Button onClick={() => void test()} disabled={!canSubmit || busy}>
              Test connection
            </Button>
          }
          actions={
            <>
              <Button onClick={() => setAdding(false)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => void add()}
                disabled={!canSubmit || busy || secureStorage === false}
              >
                Add account
              </Button>
            </>
          }
        >
          <ChoiceGroup
            label="Host"
            value={presetId}
            options={PRESET_CHOICES}
            onChange={choosePreset}
          />

          <Field label="Label">
            {(control) => (
              <TextInput
                {...control}
                data-autofocus
                value={label}
                placeholder={host || 'Acme GitLab'}
                onChange={(e) => {
                  setLabelTouched(true)
                  edit(setLabel)(e.target.value)
                }}
              />
            )}
          </Field>

          <Field
            label="Base URL"
            hint={
              customHost
                ? 'The address you open in the browser, for example https://gitlab.acme.dev.'
                : undefined
            }
            error={
              customHost && baseUrlInput.trim() !== '' && baseUrl === null
                ? 'Enter a web address that starts with http:// or https://.'
                : null
            }
          >
            {(control) => (
              <TextInput
                {...control}
                value={preset.fixedBaseUrl ?? baseUrlInput}
                disabled={!customHost}
                placeholder="https://git.example.com"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => edit(setBaseUrlInput)(e.target.value)}
              />
            )}
          </Field>

          <Field
            label="Access token"
            action={
              <Button
                variant="ghost"
                icon="external"
                onClick={() => void createToken()}
                disabled={!baseUrl}
              >
                Create token
              </Button>
            }
            hint={<>Needs the {scopeList(TOKEN_SCOPES[preset.type])} scopes.</>}
          >
            {(control) => (
              <TextInput
                {...control}
                type="password"
                value={token}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => edit(setToken)(e.target.value)}
              />
            )}
          </Field>

          {customHost ? (
            <CheckOption
              label="Allow self-signed certificate for this host"
              checked={allowInsecure}
              onChange={edit(setAllowInsecure)}
              warning={
                <>
                  Only enable this for hosts you trust. It applies to {host || 'this host'} only.
                  Certificates from your company CA already work through the system store.
                </>
              }
            />
          ) : null}

          {status.kind !== 'idle' ? (
            <p
              className={cn(
                'm-0 flex items-center gap-2.5 rounded-lg px-4 py-2.5',
                status.kind === 'ok' && 'bg-(--success-bg) text-(--success-text)',
                status.kind === 'error' && 'bg-(--warning-bg) text-destructive',
                status.kind === 'busy' && 'bg-secondary text-muted-foreground'
              )}
              role={status.kind === 'error' ? 'alert' : 'status'}
            >
              <Icon
                name={
                  status.kind === 'ok' ? 'check' : status.kind === 'error' ? 'alert' : 'refresh'
                }
              />
              <span>{status.kind === 'busy' ? `${status.text}…` : status.text}</span>
            </p>
          ) : null}
        </Dialog>
      ) : null}
    </div>
  )
}
