import { createHash } from 'node:crypto'
import type { Account } from '../shared/types'

/** Stable per type, host and user, so re-adding an account restores the repo keys that use its id. */
export function accountIdFor(a: Pick<Account, 'type' | 'baseUrl' | 'username'>): string {
  return createHash('sha256')
    .update(`${a.type}\n${a.baseUrl}\n${a.username.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32)
}
