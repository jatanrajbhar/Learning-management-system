'use client';

import { use } from 'react';
import { useAdmin, useCan } from '@/components/admin-context';
import { LoadError, Loading } from '@/components/common';
import { useApi } from '@/lib/query';
import { Studio } from './studio';

interface ClassInfo {
  id: string;
  title: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  hostAdminId: string;
  recordingStatus: string;
}

export default function StudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useAdmin();
  const canHost = useCan('live.host');
  const { data, error, isLoading } = useApi<ClassInfo>(`/admin/live-classes/${id}`);
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  // The API also enforces this; the page only hides controls that would be refused.
  const canRunStudio = canHost && (data.hostAdminId === me.id || me.permissions.includes('*'));
  return <Studio info={data} canRunStudio={canRunStudio} />;
}
