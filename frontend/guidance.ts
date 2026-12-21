import { existsSync, globSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { Root } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import type { Plugin } from 'vite'

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkStringify)
const marker = /^<!--\s*guidance\b/i
const moduleId = 'virtual:guidance'

export function extractGuidance(source: string, file: string, excerpts: Record<string, string>, urlFor: (url: string, image: boolean) => string) {
  const tree = markdown.parse(source)
  const { children } = tree
  visit(tree, 'html', (node, _, parent) => {
    if (marker.test(node.value) && parent !== tree) {
      throw new Error(file + ':' + node.position?.start.line + ': guidance markers must precede a top-level heading')
    }
  })
  for (const [index, node] of children.entries()) {
    if (node.type !== 'html' || !marker.test(node.value)) continue
    const key = /^<!-- guidance: ([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?) -->$/.exec(node.value)?.[1]
    const heading = children[index + 1]
    const at = file + ':' + node.position?.start.line
    if (!key || heading?.type !== 'heading') throw new Error(at + ': invalid guidance marker or missing heading: ' + node.value)
    if (Object.hasOwn(excerpts, key)) throw new Error(at + ': duplicate guidance key ' + key)
    let end = index + 2
    for (; end < children.length; end++) {
      const next = children[end]
      if (next.type === 'heading' && next.depth <= heading.depth) break
      if (next.type === 'html' && marker.test(next.value)) break
    }
    if (end === index + 2) throw new Error(at + ': empty guidance section ' + key)
    const section: Root = { type: 'root', children: children.slice(index + 1, end) }
    visit(section, ['link', 'image', 'definition'], link => {
      if ('url' in link) link.url = urlFor(link.url, link.type === 'image')
    })
    excerpts[key] = markdown.stringify(section)
  }
}

// Docusaurus publishes .md files at directory URLs, with an optional front matter slug.
function documentRoute(file: string, route: string) {
  if (!route.endsWith('.md')) return route
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'))?.[1]
  const slug = frontMatter?.match(/^slug:\s*['"]?([^'"\s]+)/m)?.[1]
  if (!slug) return route.slice(0, -3) + '/'
  const path = slug.startsWith('/') ? slug.slice(1) : join(dirname(route), slug).split(sep).join('/')
  return path && !path.endsWith('/') ? path + '/' : path
}

export function readGuidance(docs: string, watch: (path: string) => void) {
  const roots = {
    en: join(docs, 'external'),
    de: join(docs, 'docusaurus/i18n/de/docusaurus-plugin-content-docs/current'),
  }
  const images = new Map<string, string>()
  const excerpts: Record<'de' | 'en', Record<string, string>> = { en: {}, de: {} }
  for (const locale of ['en', 'de'] as const) {
    const root = roots[locale]
    const prefix = locale === 'de' ? '/docs/de/' : '/docs/'
    for (const file of globSync('**/*.md', { cwd: root })) {
      const path = join(root, file)
      if (relative(root, realpathSync(path)).startsWith('..')) throw new Error('Guide outside public docs: ' + file)
      watch(path)
      const source = readFileSync(path, 'utf8')
      if (!/<!--\s*guidance\b/i.test(source)) continue
      extractGuidance(source, file, excerpts[locale], (url, image) => {
        if (/^(?:[a-z]+:|\/\/)/i.test(url)) return url
        const target = url.split(/[?#]/, 1)[0]
        const suffix = url.slice(target.length)
        const local = !target ? file : join(target.startsWith('/') ? '.' : dirname(file), decodeURIComponent(target))
        // Docusaurus uses the default document when a translation is missing.
        const base = existsSync(join(root, local)) ? root : roots.en
        const asset = join(base, local)
        if (!statSync(asset, { throwIfNoEntry: false })?.isFile() || relative(base, realpathSync(asset)).startsWith('..')) {
          throw new Error(file + ': unresolved guidance reference ' + url)
        }
        watch(asset)
        const route = local.split(sep).join('/')
        if (image) {
          images.set(prefix + route, asset)
          return prefix + route
        }
        return prefix + documentRoute(asset, route) + suffix
      })
    }
  }
  if (!Object.keys(excerpts.en).length) throw new Error('No guidance found in ' + roots.en)
  return { excerpts, images }
}

export function guidance(): Plugin {
  return {
    name: 'documentation-guidance',
    resolveId(id) {
      if (id === moduleId) return '\0' + id
    },
    load(id) {
      if (id !== '\0' + moduleId) return
      const { excerpts, images } = readGuidance(resolve(import.meta.dirname, '../docs'), path => this.addWatchFile(path))
      const imports = Array.from(images, ([url, path], i) =>
        'import image' + i + ' from ' + JSON.stringify(path + '?url') + '; images[' + JSON.stringify(url) + '] = image' + i + ';')
      return ['export const images = {};', ...imports, 'export default ' + JSON.stringify(excerpts)].join('\n')
    },
  }
}
