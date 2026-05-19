import { type ChangeEvent, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Props {
  value: File | null
  onValueChange: (file: File | null) => void
  accept?: string
  buttonLabel?: string
  emptyLabel?: string
  disabled?: boolean
}

export function FilePickerButton({
  value, onValueChange, accept, buttonLabel, emptyLabel, disabled,
}: Props) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const label = buttonLabel ?? t('common.chooseFile', { defaultValue: 'Choose file' })
  const empty = emptyLabel ?? t('common.noFileSelected', { defaultValue: 'No file selected' })

  const handleButtonClick = () => {
    if (!inputRef.current) return
    // Reset the input value before opening so picking the same file again
    // still fires `change`. Browsers compare the new FileList against the
    // previous one and otherwise stay silent.
    inputRef.current.value = ''
    inputRef.current.click()
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    onValueChange(event.target.files?.[0] ?? null)
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleButtonClick}
        disabled={disabled}
      >
        <Upload className="mr-1 h-4 w-4" />
        {label}
      </Button>
      <span className="flex-1 truncate text-sm text-muted-foreground">
        {value?.name ?? empty}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  )
}
