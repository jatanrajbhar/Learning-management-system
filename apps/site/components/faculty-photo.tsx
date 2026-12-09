import { cn } from '@codeforge/ui';

/**
 * A faculty photograph uploaded in ADMIN, or a plain placeholder until one is
 * (CLAUDE.md: no illustrations or stock images). The file is served through the
 * same-origin /api proxy, sized by the 4:5 frame.
 */
export function FacultyPhoto({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  if (photoUrl) {
    return (
      // A plain <img>: the photograph is already a small upload (≤ 3 MB) and lives behind the API proxy.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photoUrl}
        alt={`Photograph of ${name}`}
        loading="lazy"
        decoding="async"
        className={cn('aspect-[4/5] w-full border border-rule bg-sunken object-cover', className)}
      />
    );
  }
  return (
    <div
      role="img"
      aria-label={`Photograph of ${name} to follow`}
      className={cn(
        'flex aspect-[4/5] w-full items-end border border-rule bg-sunken p-3',
        className,
      )}
    >
      <span className="eyebrow">Photograph to follow</span>
    </div>
  );
}
