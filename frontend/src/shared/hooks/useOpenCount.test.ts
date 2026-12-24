import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useOpenCount } from './useOpenCount'

describe('useOpenCount', () => {
  it('starts at 0 when closed and 1 when open', () => {
    expect(renderHook(() => useOpenCount(false)).result.current).toBe(0)
    expect(renderHook(() => useOpenCount(true)).result.current).toBe(1)
  })

  it('increments on each open, not on close', () => {
    const { result, rerender } = renderHook(({ open }) => useOpenCount(open), {
      initialProps: { open: false },
    })
    rerender({ open: true })
    expect(result.current).toBe(1)
    rerender({ open: false })
    expect(result.current).toBe(1)
    rerender({ open: true })
    expect(result.current).toBe(2)
    rerender({ open: true })
    expect(result.current).toBe(2)
  })
})
