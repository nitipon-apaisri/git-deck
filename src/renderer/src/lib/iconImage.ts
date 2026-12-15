// Shrinks a picked or fetched image into the 96px PNG a project stores. Needs a DOM.
import { MAX_ICON_IMAGE_BYTES } from '../../../shared/projects'

const SIZE = 96
const SIZES = [SIZE, 64, 48]

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('That file is not an image GitDeck can read'))
    img.src = src
  })
}

const readFile = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read that file'))
    reader.readAsDataURL(file)
  })

/** `source` is a `data:` URL or a File. Returns a square PNG data URL, centre-cropped. */
export async function toIconPng(source: string | Blob): Promise<string> {
  const src = typeof source === 'string' ? source : await readFile(source)
  // SVG is refused even if the file picker lets it through.
  if (!/^data:image\/(png|jpeg|webp|gif);/.test(src)) {
    throw new Error('Use a PNG, JPEG, WebP or GIF image')
  }
  const img = await load(src)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (side < 1) throw new Error('That image is empty')
  const sx = (img.naturalWidth - side) / 2
  const sy = (img.naturalHeight - side) / 2
  for (const size of SIZES) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not prepare the image')
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
    const png = canvas.toDataURL('image/png')
    // base64 is 4/3 the size of the bytes.
    if ((png.length * 3) / 4 <= MAX_ICON_IMAGE_BYTES) return png
  }
  throw new Error('That image is too detailed to shrink into an icon')
}
