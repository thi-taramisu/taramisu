import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Plugin } from 'vite'

const source = fileURLToPath(new URL('../docs/external/user-guide/damage-scenarios.md', import.meta.url))
const moduleId = 'virtual:damage-guidance'

export function guidance(): Plugin {
  return {
    name: 'documentation-guidance',
    resolveId(id) {
      if (id === moduleId) return '\0' + moduleId
    },
    load(id) {
      if (id !== '\0' + moduleId) return
      this.addWatchFile(source)
      const markdown = readFileSync(source, 'utf8')
      const nodes = fromMarkdown(markdown).children
      const excerpts: Record<string, string> = {}
      for (const [index, node] of nodes.entries()) {
        if (node.type !== 'html' || !node.value.startsWith('<!-- guidance:')) continue
        const key = /^<!-- guidance: ([\w.-]+) -->$/.exec(node.value)?.[1]
        const heading = nodes[index + 1]
        if (!key || key in excerpts || heading?.type !== 'heading') {
          throw new Error('Invalid guidance marker in ' + source + ': ' + node.value)
        }
        const end = nodes.slice(index + 2).find(next =>
          (next.type === 'heading' && next.depth <= heading.depth) ||
          (next.type === 'html' && next.value.startsWith('<!-- guidance:')),
        )
        excerpts[key] = markdown.slice(heading.position!.start.offset, end?.position?.start.offset).trim()
      }
      return 'export default ' + JSON.stringify(excerpts)
    },
  }
}
