import { useCallback, useEffect, useReducer, useState } from 'react'
import { errorMessage } from '../lib/errors'
import { reducer, initial } from '../lib/workspaceReducer'
import type { Account, Repo } from '@shared/types'
import { clearProfileCache } from './profileData'
import { LOCAL_ACCOUNT_ID } from '../lib/localRepos'

export type { AccountRepos, WorkspaceState } from '../lib/workspaceReducer'
import type { WorkspaceState } from '../lib/workspaceReducer'

export interface Workspace {
  state: WorkspaceState
  /** Re-fetch one account's repositories from the host. */
  refresh: (accountId: string) => Promise<void>
  refreshAll: () => Promise<void>
  /** Re-read which repositories are linked to a folder, after a clone, link or unlink. */
  refreshLinks: () => Promise<void>
  /** Call after the dialog added an account: shows it and loads its repositories. */
  accountAdded: (account: Account) => void
  /** Removes through main, then forgets the account here. Rejects with a plain message. */
  removeAccount: (accountId: string) => Promise<void>
  /** Folder picker, then adds the folder as a local repository. `null` when cancelled. */
  openLocal: () => Promise<Repo | null>
  /** Forgets a local repository. The folder stays on disk. */
  removeLocal: (repoKey: string) => Promise<void>
  /** Runs the first load again after it failed. */
  retryLoad: () => void
}

export function useWorkspace(): Workspace {
  const [state, dispatch] = useReducer(reducer, initial)
  const [attempt, setAttempt] = useState(0)

  const refresh = useCallback(async (accountId: string) => {
    dispatch({ type: 'loading', accountId })
    try {
      const fresh = await window.api.repos.fetch(accountId)
      dispatch({ type: 'repos', accountId, repos: fresh.data, fetchedAt: fresh.fetchedAt })
    } catch (err) {
      dispatch({ type: 'failed', accountId, error: errorMessage(err) })
    }
  }, [])

  // Launch shows the cache only: no host is contacted until the user presses a refresh icon.
  const loadCached = useCallback(async (accountId: string) => {
    try {
      const cached = await window.api.repos.cached(accountId)
      if (cached) {
        dispatch({ type: 'repos', accountId, repos: cached.data, fetchedAt: cached.fetchedAt })
      }
    } catch {
      // No cache is not an error: the list stays empty until the user refreshes.
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [secureStorage, accounts, links] = await Promise.all([
          window.api.secureStorageAvailable(),
          window.api.accounts.list(),
          window.api.local.links()
        ])
        if (cancelled) return
        dispatch({ type: 'loaded', secureStorage, accounts, links })
        // Local and cached lists load together, not one after the other.
        const loadLocal = async (): Promise<void> => {
          try {
            dispatch({
              type: 'repos',
              accountId: LOCAL_ACCOUNT_ID,
              repos: await window.api.local.repos(),
              fetchedAt: Date.now()
            })
          } catch {
            // No local list is not fatal: the accounts below still load.
          }
        }
        await Promise.all([loadLocal(), ...accounts.map((a) => loadCached(a.id))])
      } catch (err) {
        if (!cancelled) dispatch({ type: 'loadFailed', error: errorMessage(err) })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadCached, attempt])

  const retryLoad = useCallback(() => {
    dispatch({ type: 'loadStart' })
    setAttempt((n) => n + 1)
  }, [])

  const refreshAll = useCallback(
    () => Promise.all(state.accounts.map((a) => refresh(a.id))).then(() => undefined),
    [state.accounts, refresh]
  )

  const refreshLinks = useCallback(async () => {
    try {
      // The local list too: adding or removing a worktree changes it.
      dispatch({
        type: 'repos',
        accountId: LOCAL_ACCOUNT_ID,
        repos: await window.api.local.repos(),
        fetchedAt: Date.now()
      })
      dispatch({ type: 'links', links: await window.api.local.links() })
    } catch {
      // Keep the links we have: the sidebar dot is a hint, not something to fail on.
    }
  }, [])

  const accountAdded = useCallback(
    (account: Account) => {
      dispatch({ type: 'accountAdded', account })
      // A new account has no cache, so fetch it once now.
      void refresh(account.id)
    },
    [refresh]
  )

  const setLocalRepos = useCallback(async () => {
    dispatch({
      type: 'repos',
      accountId: LOCAL_ACCOUNT_ID,
      repos: await window.api.local.repos(),
      fetchedAt: Date.now()
    })
    dispatch({ type: 'links', links: await window.api.local.links() })
  }, [])

  const openLocal = useCallback(async () => {
    try {
      const repo = await window.api.local.open()
      if (repo) await setLocalRepos()
      return repo
    } catch (err) {
      throw new Error(errorMessage(err), { cause: err })
    }
  }, [setLocalRepos])

  const removeLocal = useCallback(
    async (repoKey: string) => {
      try {
        await window.api.local.remove(repoKey)
        await setLocalRepos()
      } catch (err) {
        throw new Error(errorMessage(err), { cause: err })
      }
    },
    [setLocalRepos]
  )

  const removeAccount = useCallback(async (accountId: string) => {
    try {
      await window.api.accounts.remove(accountId)
    } catch (err) {
      throw new Error(errorMessage(err), { cause: err })
    }
    clearProfileCache(accountId)
    dispatch({ type: 'accountRemoved', accountId })
  }, [])

  return {
    state,
    refresh,
    refreshAll,
    refreshLinks,
    accountAdded,
    removeAccount,
    openLocal,
    removeLocal,
    retryLoad
  }
}
