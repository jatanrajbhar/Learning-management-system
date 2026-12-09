'use client';

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  Markdown,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { faqInputSchema, type FaqInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { PageTitle } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  serverFieldErrors,
} from '@/components/common';
import { ReorderList } from '@/components/reorder-list';
import { toSlug } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Faq {
  id: string;
  categoryId: string;
  question: string;
  answer: string;
  published: boolean;
}
interface Category {
  id: string;
  name: string;
  slug: string;
  faqs: Faq[];
}

const KEY = '/admin/faq';

export default function FaqAdminPage() {
  const { data, error, isLoading } = useApi<{ categories: Category[] }>(KEY);
  const reorder = useAction(
    (ids: string[]) => api(`${KEY}/categories/order`, { method: 'PUT', body: { ids } }),
    { invalidate: [KEY] },
  );

  return (
    <>
      <PageTitle
        eyebrow="Public site"
        title="Questions (FAQ)"
        actions={<CategoryDialog trigger={<Button>New topic</Button>} />}
      >
        Shown on the Questions page and the home page. Answers use simple formatting: **bold**,
        [links](/legal/refund), and lists starting with “-”.
      </PageTitle>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.categories.length ? (
        <EmptyState title="No topics yet" description="Create a topic, then add questions to it." />
      ) : (
        <ReorderList
          items={data.categories}
          getId={(c) => c.id}
          getName={(c) => c.name}
          onReorder={(ids) => reorder.mutate(ids)}
          render={(c) => <CategoryBlock category={c} categories={data.categories} />}
        />
      )}
    </>
  );
}

function CategoryBlock({ category, categories }: { category: Category; categories: Category[] }) {
  const reorder = useAction(
    (ids: string[]) =>
      api(`${KEY}/categories/${category.id}/order`, { method: 'PUT', body: { ids } }),
    { invalidate: [KEY] },
  );
  const remove = useAction(() => api(`${KEY}/categories/${category.id}`, { method: 'DELETE' }), {
    invalidate: [KEY],
    success: 'Topic deleted.',
  });
  return (
    <div className="flex flex-col gap-3 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{category.name}</span>
        <span className="figures text-xs text-ink-subtle">#{category.slug}</span>
        <span className="ml-auto flex gap-2">
          <FaqDialog
            categories={categories}
            defaultCategoryId={category.id}
            trigger={
              <Button size="sm" variant="secondary">
                Add question
              </Button>
            }
          />
          <CategoryDialog
            category={category}
            trigger={
              <Button size="sm" variant="ghost">
                Rename
              </Button>
            }
          />
          <ConfirmButton
            label="Delete"
            variant="ghost"
            title={`Delete “${category.name}”?`}
            description="Only empty topics can be deleted."
            confirmLabel="Delete topic"
            disabled={category.faqs.length > 0}
            onConfirm={() => remove.mutateAsync(undefined)}
          />
        </span>
      </div>
      {category.faqs.length ? (
        <ReorderList
          className="ml-2"
          items={category.faqs}
          getId={(f) => f.id}
          getName={(f) => f.question}
          onReorder={(ids) => reorder.mutate(ids)}
          render={(f) => (
            <div className="flex flex-wrap items-center gap-2">
              <span>{f.question}</span>
              {!f.published ? <Badge>Hidden</Badge> : null}
              <span className="ml-auto">
                <FaqDialog
                  faq={f}
                  categories={categories}
                  trigger={
                    <Button size="sm" variant="ghost">
                      Edit
                    </Button>
                  }
                />
              </span>
            </div>
          )}
        />
      ) : (
        <p className="ml-2 text-sm text-ink-subtle">No questions in this topic.</p>
      )}
    </div>
  );
}

function CategoryDialog({ category, trigger }: { category?: Category; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category?.name ?? '');
  const [slug, setSlug] = useState(category?.slug ?? '');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const save = useAction(
    () =>
      category
        ? api(`${KEY}/categories/${category.id}`, { method: 'PATCH', body: { name, slug } })
        : api(`${KEY}/categories`, { body: { name, slug } }),
    { invalidate: [KEY], success: 'Topic saved.', silentError: true },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={category ? 'Rename topic' : 'New topic'} size="sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await save.mutateAsync(undefined);
              setOpen(false);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <Field label="Name" error={errors.fields.name}>
            <Input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!category) setSlug(toSlug(e.target.value));
              }}
            />
          </Field>
          <Field
            label="Anchor"
            hint="Used in the page address, e.g. /faq#access."
            error={errors.fields.slug}
          >
            <Input mono value={slug} onChange={(e) => setSlug(e.target.value)} />
          </Field>
          <Button type="submit" loading={save.isPending} className="self-start">
            Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FaqDialog({
  faq,
  categories,
  defaultCategoryId,
  trigger,
}: {
  faq?: Faq;
  categories: Category[];
  defaultCategoryId?: string;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(
    (values: FaqInput) =>
      faq
        ? api(`${KEY}/questions/${faq.id}`, { method: 'PATCH', body: values })
        : api(`${KEY}/questions`, { body: values }),
    { invalidate: [KEY], success: 'Question saved.', silentError: true },
  );
  const remove = useAction(() => api(`${KEY}/questions/${faq!.id}`, { method: 'DELETE' }), {
    invalidate: [KEY],
    success: 'Question deleted.',
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FaqInput>({
    resolver: zodResolver(faqInputSchema),
    defaultValues: faq ?? {
      categoryId: defaultCategoryId ?? categories[0]?.id ?? '',
      question: '',
      answer: '',
      published: false,
    },
  });
  const answer = useWatch({ control, name: 'answer' });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={faq ? 'Edit question' : 'New question'} size="lg">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={handleSubmit(async (values) => {
            setFormError(null);
            try {
              await save.mutateAsync(values);
              setOpen(false);
            } catch (error) {
              const { message, fields } = serverFieldErrors(error);
              for (const [k, v] of Object.entries(fields))
                setError(k as keyof FaqInput, { message: v });
              setFormError(message);
            }
          })}
        >
          <FormError message={formError} />
          <Field label="Topic" error={errors.categoryId?.message}>
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                />
              )}
            />
          </Field>
          <Field label="Question" error={errors.question?.message}>
            <Input {...register('question')} />
          </Field>
          <Tabs defaultValue="write">
            <TabsList>
              <TabsTrigger value="write">Answer</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="write" className="pt-3">
              <Field label="Answer" error={errors.answer?.message}>
                <Textarea rows={6} {...register('answer')} />
              </Field>
            </TabsContent>
            <TabsContent value="preview" className="pt-3">
              <Markdown
                source={answer || '_Nothing to preview yet._'}
                className="text-sm text-ink-muted"
              />
            </TabsContent>
          </Tabs>
          <Controller
            control={control}
            name="published"
            render={({ field }) => (
              <Checkbox
                label="Show on the public site"
                checked={field.value === true}
                onCheckedChange={(v) => field.onChange(v === true)}
              />
            )}
          />
          <div className="flex gap-2">
            <Button type="submit" loading={isSubmitting}>
              Save question
            </Button>
            {faq ? (
              <ConfirmButton
                label="Delete"
                variant="ghost"
                title="Delete this question?"
                description={faq.question}
                confirmLabel="Delete"
                onConfirm={async () => {
                  await remove.mutateAsync(undefined);
                  setOpen(false);
                }}
              />
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
