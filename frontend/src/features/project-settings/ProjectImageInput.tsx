import { useTranslation } from 'react-i18next'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { ImageIcon, Upload } from 'lucide-react'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { MAX_IMAGE_SIZE, IMAGE_TYPES, type ImageError, validateImage } from '@/lib/imageUpload'
import { isProjectImageSource } from '@/features/projects/projectImageSource'

/**
 * File input for the project image with a local preview. The form that contains it uploads the file (`image`) or removes
 * the saved image (`removeImage`). `defaultValue` is the saved image, which can arrive after the first render.
 */
export function ProjectImageInput({ defaultValue, generatedImage }: { defaultValue: string | null; generatedImage?: string }) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  // The object URL of the chosen file; without one, the preview shows the saved image unless it was removed.
  const [chosen, setChosen] = useState<string | null>(null)
  const [removed, setRemoved] = useState(false)
  const [error, setError] = useState<ImageError | null>(null)
  const preview = chosen ?? (removed ? null : defaultValue)

  // Object URLs keep the file in memory until they are revoked.
  useEffect(() => {
    if (!chosen) return
    return () => URL.revokeObjectURL(chosen)
  }, [chosen])

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    const fileError = file ? validateImage(file) : null
    setError(fileError)
    // Invalid files are cleared, so the preview always matches what the form submits.
    if (!file || fileError) {
      event.target.value = ''
      setChosen(null)
      return
    }
    setChosen(encodeURI(URL.createObjectURL(file)))
  }

  function remove() {
    if (inputRef.current) inputRef.current.value = ''
    setError(null)
    setRemoved(true)
    setChosen(null)
  }

  // Treat saved and locally selected image sources as URLs, never as markup.
  const imageSource = preview && (/^(https?:\/\/|blob:|\/)/i.test(preview) || isProjectImageSource(preview)) && !/[<>"']/.test(preview)
    ? preview
    : null

  return (
    <div className="grid gap-2">
      <Label htmlFor="project-image">{t('ui:image')}</Label>
      <div className="w-full max-w-md">
        <AspectRatio ratio={3 / 1} className="flex items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {imageSource ? (
            <img src={imageSource} alt={t('ui:preview')} className="size-full object-cover" />
          ) : generatedImage ? (
            <img src={generatedImage} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon aria-hidden="true" className="size-8 text-muted-foreground" />
          )}
        </AspectRatio>
      </div>
      {/* The native file input shows its own text in the browser language, so our buttons replace it. */}
      <input
        ref={inputRef}
        id="project-image"
        name="image"
        type="file"
        accept={IMAGE_TYPES.join(',')}
        onChange={handleChange}
        aria-invalid={error !== null}
        aria-describedby={error ? 'project-image-error' : undefined}
        tabIndex={-1}
        className="sr-only"
      />
      {/* An empty file input also means "unchanged", so removing the saved image needs its own field. */}
      {removed && !preview && <input type="hidden" name="removeImage" value="true" />}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
          <Upload aria-hidden="true" />
          {t('ui:uploadImage')}
        </Button>
        <Button type="button" variant="ghost" disabled={!preview} onClick={remove}>
          {t('ui:remove')}
        </Button>
      </div>
      {error && (
        <p id="project-image-error" role="alert" className="text-sm text-destructive">
          {t(error === 'type' ? 'ui:imageTypeError' : 'ui:imageSizeError', { size: MAX_IMAGE_SIZE / 1024 / 1024 })}
        </p>
      )}
    </div>
  )
}
