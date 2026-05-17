import { type ChangeEvent, useEffect, useState } from 'react'

/**
 * Local-draft state for a single controlled input bound to a remote value.
 *
 * Spreads into any `<Input>` / `<Textarea>` and:
 *  - holds the typed value locally so each keystroke doesn't re-render the
 *    rest of the tree;
 *  - syncs from `value` only when the input is NOT focused — otherwise an
 *    optimistic-rollback (or a sibling save that re-emits the list) would
 *    clobber what the user is typing;
 *  - commits to `onCommit(draft)` on blur, but only if the draft actually
 *    differs from the current upstream `value`.
 *
 * Used by gallery alt/caption inputs and LinkPicker URL/label inputs.
 */
export function useDraftField(
  value: string,
  onCommit: (next: string) => void,
) {
  const [draft, setDraft] = useState(value)
  const [isFocused, setIsFocused] = useState(false)

  useEffect(() => {
    if (!isFocused) setDraft(value)
  }, [value, isFocused])

  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.target.value)
    },
    onFocus: () => setIsFocused(true),
    onBlur: () => {
      setIsFocused(false)
      if (draft !== value) onCommit(draft)
    },
  }
}
