'use client';
import type { CreditSummary, Me, ShopView } from '@stylist/contracts';
import { createContext, useContext } from 'react';

export interface DashboardContextValue {
  me: Me;
  shops: ShopView[];
  /** The shop the panel works on: the first one for now (Decision Q56). */
  shop: ShopView | null;
  reload: () => Promise<void>;
  /** Replaces the current shop after an update, without a round trip. */
  setShop: (shop: ShopView) => void;
  /** Wallet of the current shop, kept current over SSE (docs/07 §4); null until loaded. */
  wallet: CreditSummary | null;
  reloadWallet: () => Promise<void>;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside the dashboard layout');
  return ctx;
}

/** The current shop; pages under /dashboard/settings render only when it exists. */
export function useShop(): ShopView & { setShop: (shop: ShopView) => void } {
  const { shop, setShop } = useDashboard();
  if (!shop) throw new Error('no shop yet');
  return { ...shop, setShop };
}
