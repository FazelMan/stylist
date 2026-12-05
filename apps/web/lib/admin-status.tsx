'use client';
import type { AdminAuthStatus } from '@stylist/contracts';
import { createContext, useContext } from 'react';

/** Role and TOTP state before the console session (the /admin/login page). */
export const AdminStatusContext = createContext<{
  status: AdminAuthStatus;
  reload: () => Promise<void>;
} | null>(null);

export function useAdminStatus() {
  const value = useContext(AdminStatusContext);
  if (!value) throw new Error('useAdminStatus outside the admin layout');
  return value;
}
