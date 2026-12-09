'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import type { CourseInput } from '@codeforge/validation';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { rupees } from '@/lib/can';
import { useApi } from '@/lib/query';
import { CourseForm } from './course-form';

interface CourseRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  pricePaise: number;
  priceIncludesGst: boolean;
  validityDays: number;
  chapterCount: number;
  subChapterCount: number;
  studentCount: number;
}

export default function CoursesPage() {
  const router = useRouter();
  const canWrite = useCan('courses.write');
  const { data, error, isLoading } = useApi<{ courses: CourseRow[] }>('/admin/courses');
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageTitle
        eyebrow="Courses"
        title="Courses"
        actions={
          canWrite ? (
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button>New course</Button>
              </DialogTrigger>
              <DialogContent title="New course" size="lg">
                <CourseForm
                  submitLabel="Create course"
                  onSubmit={async (values: CourseInput) => {
                    const course = await api<{ id: string }>('/admin/courses', { body: values });
                    setOpen(false);
                    router.push(`/courses/${course.id}`);
                  }}
                />
              </DialogContent>
            </Dialog>
          ) : null
        }
      >
        Build chapters and sub-chapters, link videos, upload PDFs and write the tests.
      </PageTitle>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.courses.length ? (
        <EmptyState
          title="No courses yet"
          description="Create the first course to start building chapters."
        />
      ) : (
        <Table label="Courses" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Course</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Chapters</TableHead>
              <TableHead numeric>Sub-chapters</TableHead>
              <TableHead numeric>Students</TableHead>
              <TableHead numeric>Price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.courses.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link
                    href={`/courses/${c.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {c.title}
                  </Link>
                  <span className="figures block text-xs text-ink-subtle">/{c.slug}</span>
                </TableCell>
                <TableCell>
                  <StatusBadge status={c.status} />
                </TableCell>
                <TableCell numeric>{c.chapterCount}</TableCell>
                <TableCell numeric>{c.subChapterCount}</TableCell>
                <TableCell numeric>{c.studentCount}</TableCell>
                <TableCell numeric>
                  {rupees(c.pricePaise)}
                  <span className="block text-xs text-ink-subtle">
                    {c.priceIncludesGst ? 'incl. GST' : '+ GST'}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
