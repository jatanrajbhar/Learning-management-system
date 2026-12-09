import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { OrderView } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';
import { OrderStatus } from './order-status';

export const metadata: Metadata = { title: 'Payment' };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const order = await serverJson<OrderView>(`/checkout/orders/${id}`);
  if (!order) notFound();
  return <OrderStatus initial={order} />;
}
