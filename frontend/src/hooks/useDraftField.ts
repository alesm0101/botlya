import { type ChangeEvent, useEffect, useRef, useState } from 'react'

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
 * Uses the "adjust state during render" pattern (see
 * https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes)
 * to react to `value` changes without an effect — keeps the
 * `react-hooks/set-state-in-effect` rule happy and avoids the cascading
 * re-render the equivalent useEffect would trigger.
 *
 * Used by gallery alt/caption inputs and LinkPicker URL/label inputs.
 */
export function useDraftField(
  value: string,
  onCommit: (next: string) => void,
) {
  const [draft, setDraft] = useState(value)
  const [isFocused, setIsFocused] = useState(false)
  const [lastSyncedValue, setLastSyncedValue] = useState(value)

  // Adjust draft when the upstream value changes — but only if the user
  // isn't currently editing. Done during render so React batches it with
  // the parent's update; no extra render pass.
  if (value !== lastSyncedValue) {
    setLastSyncedValue(value)
    if (!isFocused) setDraft(value)
  }

  // Refs let the unmount cleanup read the latest draft + value + onCommit
  // without re-binding the effect on every render. Without this, typing
  // into a field and then closing the dialog (or hiding the row via the
  // delete button — anything that unmounts the input before `onBlur` can
  // fire) silently discards what the user typed.
  const draftRef = useRef(draft)
  const valueRef = useRef(value)
  const onCommitRef = useRef(onCommit)
  const isFocusedRef = useRef(isFocused)
  // Sync refs in a post-commit effect (not during render) to satisfy the
  // react-hooks/refs-during-render rule. The cleanup runs only on unmount.
  useEffect(() => {
    draftRef.current = draft
    valueRef.current = value
    onCommitRef.current = onCommit
    isFocusedRef.current = isFocused
  })
  useEffect(() => () => {
    if (!isFocusedRef.current) return
    if (draftRef.current === valueRef.current) return
    onCommitRef.current(draftRef.current)
  }, [])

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
