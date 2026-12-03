import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  avatarFor,
  avatarMap,
  identiconCells,
  noreplyAvatar
} from '../src/renderer/src/lib/commitAvatar'

test('noreply emails map to the GitHub avatar, other emails do not', () => {
  assert.equal(
    noreplyAvatar('12345+octo@users.noreply.github.com'),
    'https://avatars.githubusercontent.com/u/12345?s=48'
  )
  assert.equal(
    noreplyAvatar('octo@users.noreply.github.com'),
    'https://github.com/octo.png?size=48'
  )
  assert.equal(noreplyAvatar('a@example.com'), undefined)
  assert.equal(noreplyAvatar('x/../y@users.noreply.github.com'), undefined)
})

test('avatarFor matches the exact lower-cased email only', () => {
  const map = avatarMap([
    {
      name: 'Ann',
      login: 'ann',
      email: 'Ann@Example.com',
      avatarUrl: 'https://h/ann.png',
      commits: 3
    },
    { name: 'Bob', login: 'bob', email: '', avatarUrl: 'https://h/bob.png', commits: 1 }
  ])
  assert.equal(avatarFor('ann@example.com', map), 'https://h/ann.png')
  assert.equal(avatarFor('bob@example.com', map), undefined)
  assert.equal(avatarFor('', map), undefined)
})

test('identiconCells is 25 mirrored flags and stable per seed', () => {
  const a = identiconCells('Ann@Example.com')
  assert.equal(a.length, 25)
  assert.deepEqual(a, identiconCells('ann@example.com'))
  for (let r = 0; r < 5; r++) {
    assert.equal(a[r * 5], a[r * 5 + 4])
    assert.equal(a[r * 5 + 1], a[r * 5 + 3])
  }
  assert.notDeepEqual(a, identiconCells('someone.else@example.com'))
})

test('the repo user.email gets the connected account photo', () => {
  const map = avatarMap([], { email: 'Me@Example.com', avatarUrl: 'https://h/me.png' })
  assert.equal(avatarFor('me@example.com', map), 'https://h/me.png')
  assert.equal(avatarMap([], { email: 'me@example.com' }).size, 0)
})
