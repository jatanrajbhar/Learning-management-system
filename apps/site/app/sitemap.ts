import type { MetadataRoute } from 'next';
import { getCourses, getLegalList } from '@/lib/api';
import { SITE_URL } from '@/lib/site';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [courses, legal] = await Promise.all([getCourses(), getLegalList()]);
  const now = new Date();
  const page = (path: string, priority: number, lastModified: Date = now) => ({
    url: `${SITE_URL}${path}`,
    lastModified,
    priority,
  });
  return [
    page('', 1),
    page('/courses', 0.9),
    ...courses.map((c) => page(`/courses/${c.slug}`, 0.9)),
    page('/pricing', 0.8),
    page('/faculty', 0.6),
    page('/faq', 0.6),
    page('/contact', 0.5),
    page('/verify', 0.4),
    page('/legal', 0.3),
    ...legal.map((d) => page(`/legal/${d.slug}`, 0.2, new Date(d.updatedAt))),
  ];
}
