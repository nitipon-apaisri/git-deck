import inter400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?inline'
import inter500 from '@fontsource/inter/files/inter-latin-500-normal.woff2?inline'
import inter600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?inline'
import inter700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?inline'
import mono400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?inline'
import { inlineVars } from '@shared/wrapped'

const FONTS = [
  ['Inter', 400, inter400],
  ['Inter', 500, inter500],
  ['Inter', 600, inter600],
  ['Inter', 700, inter700],
  ['JetBrains Mono', 400, mono400]
]
  .map(
    ([family, weight, url]) =>
      `@font-face{font-family:'${family}';font-weight:${weight};src:url(${url}) format('woff2')}`
  )
  .join('')

/** Draws the card at twice its size and downloads it. An image sees no app CSS or fonts. */
export async function saveCardPng(svg: SVGSVGElement, fileName: string): Promise<void> {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', '880')
  clone.setAttribute('height', '1520')
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = FONTS
  clone.prepend(style)
  const computed = getComputedStyle(svg)
  const markup = inlineVars(new XMLSerializer().serializeToString(clone), (name) =>
    computed.getPropertyValue(name)
  )
  // A data URL: the CSP allows `data:` images, not `blob:`.
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode().catch(() => {
    throw new Error('The image could not be drawn')
  })
  const canvas = document.createElement('canvas')
  canvas.width = 880
  canvas.height = 1520
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The image could not be drawn')
  context.drawImage(image, 0, 0)
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = fileName
  link.click()
}
