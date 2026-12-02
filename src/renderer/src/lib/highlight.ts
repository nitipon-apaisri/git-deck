// Syntax colouring for the conflict editor. highlight.js core with a fixed set of languages, so
// only those are bundled. Its output is class names, coloured from the --syntax-* tokens.
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const LANGUAGES = {
  bash,
  c,
  cpp,
  csharp,
  css,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  markdown,
  php,
  python,
  ruby,
  rust,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml
}
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language)

type Language = keyof typeof LANGUAGES

const BY_EXTENSION: Record<string, Language> = {
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  go: 'go',
  ini: 'ini',
  toml: 'ini',
  java: 'java',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  kt: 'kotlin',
  kts: 'kotlin',
  md: 'markdown',
  php: 'php',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  scss: 'scss',
  sql: 'sql',
  swift: 'swift',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  vue: 'xml',
  yml: 'yaml',
  yaml: 'yaml'
}

/** The language for a file name, `null` when it is not one we colour. */
export function languageOf(path: string): Language | null {
  const name = path.split('/').pop() ?? ''
  if (name === 'Dockerfile' || name === 'Makefile') return null
  const dot = name.lastIndexOf('.')
  return dot > 0 ? (BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null) : null
}

/** Bigger texts stay plain: colouring them would stall the window. */
export const MAX_HIGHLIGHT_CHARS = 256 * 1024

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * One HTML string per line of `lines`, safe to set as innerHTML: highlight.js escapes the text,
 * and the plain path escapes it here. A span that crosses a line break (a block comment, a
 * multi-line string) is closed at the end of the line and opened again on the next.
 */
export function highlightLines(lines: string[], language: Language | null): string[] {
  const text = lines.join('\n')
  if (language === null || text.length > MAX_HIGHLIGHT_CHARS) return lines.map(escapeHtml)
  const html = hljs.highlight(text, { language, ignoreIllegals: true }).value
  const out: string[] = []
  const open: string[] = []
  let line = ''
  let last = 0
  for (const m of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    line += html.slice(last, m.index)
    last = m.index + m[0].length
    if (m[0] === '\n') {
      out.push(line + '</span>'.repeat(open.length))
      line = open.join('')
    } else {
      if (m[0] === '</span>') open.pop()
      else open.push(m[0])
      line += m[0]
    }
  }
  out.push(line + html.slice(last))
  return out
}
