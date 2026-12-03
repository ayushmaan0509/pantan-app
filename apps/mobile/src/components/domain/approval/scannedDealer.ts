import { create } from 'zustand';

/**
 * Hands the dealer ID read by ScanDealerQr back to the "Your dealer" field that opened it
 * (sign-up step 4 or Change Dealer). The field consumes it once.
 */
type ScannedDealerState = {
  id: string | null;
  set(id: string): void;
  clear(): void;
};

export const useScannedDealer = create<ScannedDealerState>((set) => ({
  id: null,
  set: (id) => set({ id }),
  clear: () => set({ id: null }),
}));
