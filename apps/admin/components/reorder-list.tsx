'use client';

import { cn } from '@codeforge/ui';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useState, type ReactNode } from 'react';

interface ReorderListProps<T> {
  items: T[];
  getId: (item: T) => string;
  /** Used in button labels: "Move <name> up". */
  getName: (item: T) => string;
  render: (item: T, index: number) => ReactNode;
  /** Called with every id in the new order. */
  onReorder: (ids: string[]) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Drag-and-drop ordering with keyboard-accessible "Move up / Move down" buttons on every row
 * (CLAUDE.md: full keyboard use). The new order is shown immediately and saved by onReorder.
 */
export function ReorderList<T>({
  items,
  getId,
  getName,
  render,
  onReorder,
  disabled,
  className,
}: ReorderListProps<T>) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [local, setLocal] = useState<{ source: T[]; order: string[] } | null>(null);

  // Show the locally reordered list until fresh data arrives from the server.
  const order = local && local.source === items ? local.order : items.map(getId);
  const byId = new Map(items.map((item) => [getId(item), item]));
  const ordered = order.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);

  const commit = (next: string[]) => {
    setLocal({ source: items, order: next });
    onReorder(next);
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target]!, next[index]!];
    commit(next);
  };

  const drop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const next = order.filter((id) => id !== dragId);
    next.splice(
      next.indexOf(targetId) + (order.indexOf(dragId) < order.indexOf(targetId) ? 1 : 0),
      0,
      dragId,
    );
    commit(next);
  };

  return (
    <ol className={cn('flex flex-col border-t border-rule', className)}>
      {ordered.map((item, index) => {
        const id = getId(item);
        const name = getName(item);
        return (
          <li
            key={id}
            draggable={!disabled}
            onDragStart={(e) => {
              setDragId(id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOverId(id);
            }}
            onDragLeave={() => setOverId((v) => (v === id ? null : v))}
            onDrop={(e) => {
              e.preventDefault();
              drop(id);
              setDragId(null);
              setOverId(null);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
            className={cn(
              'flex items-start gap-2 border-b border-rule bg-surface py-2 pr-2',
              dragId === id && 'opacity-50',
              overId === id && dragId !== id && 'border-b-primary',
            )}
          >
            {disabled ? (
              <span className="w-14" />
            ) : (
              <div className="flex shrink-0 items-center pl-1 pt-1">
                <GripVertical
                  aria-hidden
                  className="size-4 cursor-grab text-ink-subtle"
                  strokeWidth={1.5}
                />
                <button
                  type="button"
                  aria-label={`Move ${name} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  className="inline-flex size-6 items-center justify-center rounded-xs text-ink-muted hover:bg-sunken disabled:opacity-30"
                >
                  <ArrowUp aria-hidden className="size-3.5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${name} down`}
                  disabled={index === ordered.length - 1}
                  onClick={() => move(index, 1)}
                  className="inline-flex size-6 items-center justify-center rounded-xs text-ink-muted hover:bg-sunken disabled:opacity-30"
                >
                  <ArrowDown aria-hidden className="size-3.5" strokeWidth={1.5} />
                </button>
              </div>
            )}
            <div className="min-w-0 flex-1">{render(item, index)}</div>
          </li>
        );
      })}
    </ol>
  );
}
