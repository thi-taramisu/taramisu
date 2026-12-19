import { describe, expect, it } from 'vitest'
import { generatedProjectImage, isProjectImageSource } from './projectImageSource'

function tint(src: string) {
  const svg = new DOMParser().parseFromString(decodeURIComponent(src.split(',')[1]), 'image/svg+xml')
  return svg.querySelector('rect[opacity]')?.getAttribute('fill')
}

describe('isProjectImageSource', () => {
  it.each(['data:image/png;base64,iVBORw==', 'data:image/jpeg;base64,/9j/4A=='])('accepts a loaded title image: %s', (source) => {
    expect(isProjectImageSource(source)).toBe(true)
  })

  it.each([
    undefined,
    '',
    'blob:http://localhost/1234-5678',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,iVBORw=="><img src=x onerror=alert(1)>',
    'https://example.com/tracker.png',
    '//example.com/tracker.png',
  ])('rejects anything else: %s', (source) => {
    expect(isProjectImageSource(source)).toBe(false)
  })
})

describe('generatedProjectImage', () => {
  it('returns a stable local SVG based on the project ID', () => {
    const image = generatedProjectImage('project-1')

    expect(image).toMatch(/^data:image\/svg\+xml[;,]/)
    expect(generatedProjectImage('project-1')).toBe(image)
    expect(tint(image)).toMatch(/^#[0-9a-f]{6}$/i)
    expect(decodeURIComponent(image)).toContain(`color="${tint(image)}"`)
    expect(tint(generatedProjectImage('project-2'))).not.toBe(tint(image))
  })
})
