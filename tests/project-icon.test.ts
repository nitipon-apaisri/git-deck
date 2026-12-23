import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  MAX_ICON_IMAGE_BYTES,
  createProject,
  isImageIcon,
  isValidIcon
} from '../src/shared/projects'
import { readEmojiField } from '../src/renderer/src/lib/projectForm'
import { MAX_FETCH_BYTES, fetchIconImage } from '../src/main/iconImage'
import { configureFetch } from '../src/main/http'

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PNG = `data:image/png;base64,${PNG_B64}`
const png = Buffer.from(PNG_B64, 'base64')

test('isImageIcon accepts a PNG data URL and nothing looser', () => {
  assert.equal(isImageIcon(PNG), true)
  assert.equal(isValidIcon(PNG), true)
  assert.equal(isImageIcon(PNG.replace('image/png', 'image/svg+xml')), false)
  assert.equal(isImageIcon(PNG.replace('image/png', 'image/jpeg')), false)
  assert.equal(isImageIcon('https://example.com/a.png'), false)
  // Right prefix, body that is not a PNG.
  assert.equal(
    isImageIcon(`data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}`),
    false
  )
  assert.equal(isImageIcon(`${PNG}!`), false)
  assert.equal(isImageIcon('data:image/png;base64,'), false)
})

test('isImageIcon caps the decoded size', () => {
  const body = Buffer.concat([png, Buffer.alloc(MAX_ICON_IMAGE_BYTES)]).toString('base64')
  assert.equal(isImageIcon(`data:image/png;base64,${body}`), false)
})

test('a project keeps an image icon and the emoji field does not take it', () => {
  const p = createProject([], { name: 'Pic', icon: PNG })
  assert.equal(p.icon, PNG)
  assert.deepEqual(readEmojiField(PNG), { kind: 'invalid' })
  assert.throws(() => createProject([], { name: 'Bad', icon: 'data:image/png;base64,AAAA' }))
})

const reply = (body: Uint8Array | string, init: ResponseInit = {}): Response =>
  new Response(body as BodyInit, { status: 200, ...init })

afterEach(() => configureFetch((input, init) => fetch(input, init)))

test('fetchIconImage returns a data URL for a real image', async () => {
  let seen: RequestInit | undefined
  configureFetch(async (_url, init) => {
    seen = init
    return reply(png, { headers: { 'content-type': 'text/html' } })
  })
  assert.equal(await fetchIconImage(' https://example.com/a.png '), PNG)
  // Nothing of the user's travels with it.
  assert.equal(seen?.headers, undefined)
})

test('fetchIconImage refuses other schemes, SVG, HTML and failures', async () => {
  configureFetch(async () => reply('<svg xmlns="http://www.w3.org/2000/svg"/>'))
  await assert.rejects(fetchIconImage('ftp://example.com/a.png'), /http and https/)
  await assert.rejects(fetchIconImage('file:///etc/passwd'), /http and https/)
  await assert.rejects(fetchIconImage('not a url'), /full image URL/)
  await assert.rejects(fetchIconImage('https://example.com/a.svg'), /not a PNG, JPEG, WebP or GIF/)
  configureFetch(async () => reply('nope', { status: 404 }))
  await assert.rejects(fetchIconImage('https://example.com/a.png'), /404/)
  configureFetch(async () => {
    throw new Error('boom https://secret')
  })
  await assert.rejects(fetchIconImage('https://example.com/a.png'), /Could not reach that URL/)
})

test('fetchIconImage stops at 2 MB', async () => {
  const big = Buffer.concat([png, Buffer.alloc(MAX_FETCH_BYTES)])
  configureFetch(async () => reply(big))
  await assert.rejects(fetchIconImage('https://example.com/big.png'), /larger than 2 MB/)
  configureFetch(async () => reply(png, { headers: { 'content-length': String(big.length) } }))
  await assert.rejects(fetchIconImage('https://example.com/big.png'), /larger than 2 MB/)
})

test('fetchIconImage knows JPEG, WebP and GIF by their bytes', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])
  const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ')
  const gif = Buffer.from('GIF89a\0\0')
  for (const [bytes, mime] of [
    [jpeg, 'jpeg'],
    [webp, 'webp'],
    [gif, 'gif']
  ] as const) {
    configureFetch(async () => reply(bytes))
    const out = await fetchIconImage('https://example.com/x')
    assert.ok(out.startsWith(`data:image/${mime};base64,`))
  }
})
