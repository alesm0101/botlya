import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { FilePickerButton } from '@/components/ui/custom/file-picker-button'
import {
  DialogDescription,
} from '@/components/ui/dialog'
import { clearBlockImage, type PageBlock } from '@/lib/pages'
import { readApiError } from '@/lib/api'

interface Props {
  pageId: string
  block: PageBlock | null
  /** True when this block type carries an image (hero / image). */
  supportsImage: boolean
  imageFile: File | null
  setImageFile: (file: File | null) => void
  /** Object URL for the picked file (created+revoked by the parent). */
  imagePreviewUrl: string | null
  onSaved: (block: PageBlock) => void
}

/**
 * Top section of `BlockEditDialog` for blocks that have a canonical image.
 * Renders the description, optional preview, file picker, and Delete /
 * pending hint. Stays a presentational component — the parent owns the
 * picked-file state and the blob URL lifecycle.
 */
export function BlockImageSection({
  pageId, block, supportsImage, imageFile, setImageFile, imagePreviewUrl, onSaved,
}: Props) {
  const { t } = useTranslation()
  const blockImage = block?.image ?? ''
  const previewSrc = imagePreviewUrl ?? blockImage
  const hasPreview = Boolean(previewSrc)
  const [clearing, setClearing] = useState(false)

  return (
    <>
      <DialogDescription className="cmp-block-image-section text-muted-foreground text-sm">
        {supportsImage
          ? t('pages.blocks.editDescriptionWithImage', {
              defaultValue:
                'Edit the content for this locale. Block type, order and the image are shared across languages.',
            })
          : t('pages.blocks.editDescription', {
              defaultValue:
                'Edit the content for this locale. Block type and order are shared across languages.',
            })}
      </DialogDescription>
      {supportsImage && (
        <div className="space-y-1.5">
          <Label>{t('pages.blocks.fields.image', { defaultValue: 'Image' })}</Label>
          {hasPreview && (
            <div className="overflow-hidden rounded-md border border-border bg-muted">
              <img
                src={previewSrc}
                alt=""
                className="block max-h-48 w-full object-contain"
              />
            </div>
          )}
          <FilePickerButton
            value={imageFile}
            onValueChange={setImageFile}
            accept="image/*"
            buttonLabel={blockImage
              ? t('pages.blocks.imageReplace', { defaultValue: 'Replace image' })
              : t('pages.blocks.imageChoose', { defaultValue: 'Choose image' })}
          />
          {block && blockImage && !imageFile && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive"
              disabled={clearing}
              onClick={async () => {
                if (clearing) return
                setClearing(true)
                try {
                  const updated = await clearBlockImage(pageId, block.id)
                  onSaved(updated)
                  toast.success(t('pages.blocks.imageDeleted', { defaultValue: 'Image deleted' }))
                } catch (err) {
                  toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not delete' }))
                } finally {
                  setClearing(false)
                }
              }}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              {clearing
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('pages.blocks.imageDelete', { defaultValue: 'Delete image' })}
            </Button>
          )}
          {imageFile && (
            <p className="text-xs text-muted-foreground">
              {t('pages.blocks.imagePending', {
                name: imageFile.name,
                defaultValue: 'New image: {{name}} (will be uploaded on save)',
              })}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t('pages.blocks.imageSharedHint', {
              defaultValue: 'Shared across all languages. Manage from the block actions menu.',
            })}
          </p>
        </div>
      )}
    </>
  )
}
