import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ProjectImage } from './ProjectImage'
import { generatedProjectImage } from './projectImageSource'

function tint(src: string) {
  const svg = new DOMParser().parseFromString(decodeURIComponent(src.split(',')[1]), 'image/svg+xml')
  return svg.querySelector('rect[opacity]')?.getAttribute('fill')
}

it('uses the generated cover as a decorative image', () => {
  render(<ProjectImage projectId="project-1" />)
  expect(screen.getByAltText('')).toHaveAttribute('src', generatedProjectImage('project-1'))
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
