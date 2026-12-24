import { create } from 'zustand'

interface SidebarState {
  isOpen: boolean
  isMobileMenuOpen: boolean
  toggle: () => void
  open: () => void
  close: () => void
  openMobileMenu: () => void
  closeMobileMenu: () => void
}

export const useSidebarStore = create<SidebarState>((set) => ({
  isOpen: true,
  isMobileMenuOpen: false,
  toggle: () => set((state) => ({ isOpen: !state.isOpen })),
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
  openMobileMenu: () => set({ isMobileMenuOpen: true }),
  closeMobileMenu: () => set({ isMobileMenuOpen: false }),
}))
