import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { extractGuidance, readGuidance } from './guidance.ts'

it('includes subsections, stops at a peer or a new marker and ignores fenced examples', () => {
  const excerpts: Record<string, string> = {}
  extractGuidance([
    '```md', '<!-- guidance: ignored -->', '```', '',
    '<!-- guidance: item -->', '## Item', '### Details', 'Text',
    '<!-- guidance: item.name -->', '### Name', 'Field', '### Next', 'Other',
  ].join('\n'), 'guide.md', excerpts, url => url)
  expect(Object.keys(excerpts)).toEqual(['item', 'item.name'])
  expect(excerpts.item).toContain('Details')
  expect(excerpts.item).not.toContain('Field')
  expect(excerpts['item.name']).not.toContain('Other')
})

it.each([
  '<!-- guidance: invalid key -->\n## Heading',
  '<!-- guidance: item -->\n\nNo heading',
  '<!-- guidance: item -->\n## Empty',
  '> <!-- guidance: item -->',
])('rejects invalid annotations in %s', source => {
  expect(() => extractGuidance(source, 'guide.md', {}, url => url)).toThrow('guide.md:1')
})

it('rejects duplicate keys across documents in the same locale', () => {
  const index = {}
  const add = () => extractGuidance('<!-- guidance: item -->\n## Title\nText', 'item.md', index, url => url)
  add()
  expect(add).toThrow('duplicate guidance key item')
})

it('resolves anchors, slugs and public images and rejects missing or private files', ({ onTestFinished }) => {
  const docs = mkdtempSync(join(tmpdir(), 'guidance-'))
  onTestFinished(() => rmSync(docs, { recursive: true }))
  const root = join(docs, 'external')
  mkdirSync(root)
  const guide = (body: string) => writeFileSync(join(root, 'guide.md'), '<!-- guidance: item -->\n## Item\n' + body)
  writeFileSync(join(root, 'other.md'), '---\nslug: /help\n---\n## Details')
  writeFileSync(join(root, 'chart.svg'), '<svg/>')
  guide('[Other](other.md#details) [Top](#item) ![Chart](chart.svg)')
  const { excerpts, images } = readGuidance(docs, vi.fn())
  expect(excerpts.en.item).toContain('/docs/help/#details')
  expect(excerpts.en.item).toContain('/docs/guide/#item')
  expect(excerpts.en.item).toContain('![Chart](/docs/chart.svg)')
  expect(images.get('/docs/chart.svg')).toBe(join(root, 'chart.svg'))
  guide('![Missing](missing.png)')
  expect(() => readGuidance(docs, vi.fn())).toThrow('missing.png')
  writeFileSync(join(docs, 'private.md'), 'Private')
  guide('[Private](../private.md)')
  expect(() => readGuidance(docs, vi.fn())).toThrow('private.md')
})
