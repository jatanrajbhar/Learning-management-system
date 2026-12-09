import { Alert, Button } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Quote } from '@/lib/billing';
import { getCurrentStudent, serverApi } from '@/lib/server-api';
import { CheckoutForm } from './checkout-form';

export const metadata: Metadata = { title: 'Checkout' };

type Search = Promise<Record<string, string | string[] | undefined>>;

/** SITE "Enrol" and LEARN "Subscribe" link here with ?course=…&coupon=… (SPEC §0). */
export default async function CheckoutPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const slug = typeof params.course === 'string' ? params.course.slice(0, 120) : null;
  const couponParam = typeof params.coupon === 'string' ? params.coupon.trim().slice(0, 32) : '';
  if (!slug) redirect('/courses');

  const current = await getCurrentStudent();
  if (!current) redirect(`/login?next=${encodeURIComponent(`/checkout?course=${slug}`)}`);

  // First quote on the server, with the state from the student's profile.
  let res = await serverApi('/checkout/quote', {
    courseSlug: slug,
    couponCode: couponParam,
    billing: { stateCode: current.user.stateCode },
  });
  // A malformed coupon in the link should not block the page.
  if (res.status === 400 && couponParam) {
    res = await serverApi('/checkout/quote', {
      courseSlug: slug,
      billing: { stateCode: current.user.stateCode },
    });
  }
  if (res.status === 404) {
    return (
      <div className="flex max-w-xl flex-col gap-6">
        <p className="eyebrow">Checkout</p>
        <h1 className="text-3xl">This course is not open for enrolment</h1>
        <Alert tone="info">
          It may have been withdrawn or renamed. See the courses that are open now.
        </Alert>
        <Button asChild variant="secondary" className="self-start">
          <Link href="/courses">See courses</Link>
        </Button>
      </div>
    );
  }
  if (!res.ok) throw new Error(`Checkout quote failed (${res.status})`);
  const quote = (await res.json()) as Quote;

  return (
    <CheckoutForm
      initialQuote={quote}
      initialCoupon={quote.coupon?.valid ? quote.coupon.code : ''}
      couponNotice={quote.coupon && !quote.coupon.valid ? quote.coupon.message : null}
      student={{ email: current.user.email, stateCode: current.user.stateCode }}
    />
  );
}
