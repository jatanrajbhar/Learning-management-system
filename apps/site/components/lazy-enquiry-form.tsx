'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

const EnquiryForm = dynamic(() => import('./enquiry-form').then((m) => m.EnquiryForm), {
  ssr: false,
  loading: () => <FormSpace />,
});

/** Holds the form's height so the page does not jump when it arrives. */
function FormSpace() {
  return <div className="min-h-[38rem] max-w-xl" aria-hidden />;
}

/**
 * The enquiry form for pages where it sits far down (the home page). Its code (form library,
 * validation, Turnstile) loads only when the visitor scrolls near it, which keeps the first view
 * fast on phones. /contact uses the form directly.
 */
export function LazyEnquiryForm() {
  const anchor = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = anchor.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={anchor}>
      {show ? (
        <EnquiryForm />
      ) : (
        <>
          <FormSpace />
          <noscript>
            <p className="text-sm text-ink-muted">
              The form needs JavaScript. You can also write to us from the Contact page.
            </p>
          </noscript>
        </>
      )}
    </div>
  );
}
