// No electron import: fetches a remote image for a project icon with the app's fetch.
import { appFetch } from './http'

/** The most bytes read from a URL. The renderer shrinks the image to a 96px PNG afterwards. */
export const MAX_FETCH_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 10_000

type Format = 'png' | 'jpeg' | 'webp' | 'gif'

// Judged by the bytes, not the Content-Type header: a server can call SVG or HTML "image/png".
function sniff(b: Uint8Array): Format | null {
  const at = (i: number, s: string): boolean => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (b.length >= 8 && b[0] === 0x89 && at(1, 'PNG') && b[4] === 0x0d) return 'png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 12 && at(0, 'RIFF') && at(8, 'WEBP')) return 'webp'
  if (b.length >= 6 && (at(0, 'GIF87a') || at(0, 'GIF89a'))) return 'gif'
  return null
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'))
  if (declared > MAX_FETCH_BYTES) throw new Error('The image is larger than 2 MB')
  if (!res.body) throw new Error('The URL did not return an image')
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_FETCH_BYTES) {
      await reader.cancel()
      throw new Error('The image is larger than 2 MB')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/** Downloads a PNG, JPEG, WebP or GIF and returns it as a `data:` URL. SVG and anything else is refused. */
export async function fetchIconImage(url: string): Promise<string> {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    throw new Error('Enter a full image URL, starting with https://')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https image URLs work')
  }
  let res: Response
  try {
    // No headers: nothing of the user's goes to this host.
    res = await appFetch(parsed.href, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new Error('Could not reach that URL')
  }
  if (!res.ok) throw new Error(`The server answered ${res.status}`)
  const bytes = await readCapped(res)
  const format = sniff(bytes)
  if (!format) throw new Error('That URL is not a PNG, JPEG, WebP or GIF image')
  return `data:image/${format};base64,${Buffer.from(bytes).toString('base64')}`
}
