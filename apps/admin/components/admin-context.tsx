'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { can } from '@/lib/can';

export interface AdminIdentity {
  id: string;
  fullName: string;
  email: string;
  role: string;
  permissions: string[];
}

const AdminContext = createContext<AdminIdentity | null>(null);

export function AdminProvider({ admin, children }: { admin: AdminIdentity; children: ReactNode }) {
  return <AdminContext.Provider value={admin}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminIdentity {
  const admin = useContext(AdminContext);
  if (!admin) throw new Error('useAdmin outside AdminProvider');
  return admin;
}

/** Whether the signed-in role grants every listed permission. */
export function useCan(...permissions: string[]): boolean {
  return can(useAdmin().permissions, ...permissions);
}
