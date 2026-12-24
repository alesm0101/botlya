import { useState } from 'react'

/** Counts how many times `open` went from false to true (1 if it starts open).
 *  Use it as a `key` so a dialog remounts — with fresh form and local state —
 *  on every open, instead of resetting that state in an effect. */
export function useOpenCount(open: boolean): number {
  const [count, setCount] = useState(open ? 1 : 0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setCount(count + 1)
  }
  return count
}
