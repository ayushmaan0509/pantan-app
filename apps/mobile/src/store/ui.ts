import { create } from 'zustand';

/** Global overlays that aren't routes: the side menu, toasts and the demo panel. */
type Toast = { id: number; message: string };

type UiState = {
  menuOpen: boolean;
  demoOpen: boolean;
  toast: Toast | null;
  openMenu(): void;
  closeMenu(): void;
  openDemo(): void;
  closeDemo(): void;
  showToast(message: string): void;
  hideToast(): void;
};

let toastSeq = 0;

export const useUi = create<UiState>((set) => ({
  menuOpen: false,
  demoOpen: false,
  toast: null,
  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  openDemo: () => set({ demoOpen: true, menuOpen: false }),
  closeDemo: () => set({ demoOpen: false }),
  showToast: (message) => set({ toast: { id: ++toastSeq, message } }),
  hideToast: () => set({ toast: null }),
}));

/** Fire-and-forget toast from anywhere (build spec §8: dark pill, 2.5 s). */
export const toast = (message: string) => useUi.getState().showToast(message);
