import { Avatar, Style } from '@dicebear/core'
import slice from '@dicebear/styles/slice.json'

// Include the translucent tint in the SVG so it follows the chosen shape's colour in every preview.
const tint = {
  type: 'element',
  name: 'rect',
  attributes: { width: '100%', height: '100%', fill: { type: 'color', name: 'body' }, opacity: '.16' },
}
const style = new Style({ ...slice, canvas: { ...slice.canvas, elements: [tint, ...slice.canvas.elements] } })

export function generatedProjectImage(projectId: string) {
  return new Avatar(style, { seed: projectId, backgroundColor: [] }).toDataUri()
}

/** Only data URLs of the image types the backend stores are shown; `readImage` creates them. */
export function isProjectImageSource(source: string | undefined): source is string {
  return source !== undefined && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]*={0,2}$/.test(source)
}
