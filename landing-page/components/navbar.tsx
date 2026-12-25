'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { WEB_APPS } from '@/lib/web-apps';

const links = [
  { href: '#for-coaches', label: 'For coaches' },
  { href: '#for-clients', label: 'For clients' },
  { href: '#faq', label: 'FAQ' },
  { href: '#get-started', label: 'Get started' },
];

const apps = [
  { app: 'coach', label: 'Coach app', hint: 'Manage your clients and plans' },
  { app: 'client', label: 'Client app', hint: 'Follow your coach’s plan' },
] as const;

export function Wordmark({ tone = 'forest' }: { tone?: 'forest' | 'cream' }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight ${tone === 'cream' ? 'text-cream' : 'text-forest'}`}>
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <rect width="26" height="26" rx="8" className={tone === 'cream' ? 'fill-cream' : 'fill-forest'} />
        <path d="M17.5 9.2a5.5 5.5 0 100 7.6" fill="none" stroke="#C96F4A" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      CoachFolio
    </span>
  );
}

export function Navbar() {
  // One at a time: the section links (phones) or the choice of app.
  const [open, setOpen] = useState<'links' | 'apps' | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const linksButtonRef = useRef<HTMLButtonElement | null>(null);
  const appsButtonRef = useRef<HTMLButtonElement | null>(null);
  const linksId = useId();
  const appsId = useId();

  // Escape closes and hands focus back; a press or focus outside just closes.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(null);
      (open === 'apps' ? appsButtonRef : linksButtonRef).current?.focus();
    };
    const onOutside = (event: Event) => {
      if (!headerRef.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('focusin', onOutside);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
    };
  }, [open]);

  return (
    <header ref={headerRef} className="sticky top-0 z-50 bg-forest text-cream">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10 focus:rounded-full focus:bg-cream focus:px-4 focus:py-2 focus:text-forest"
      >
        Skip to content
      </a>
      <nav aria-label="Main" className="relative mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <a href="#top" aria-label="CoachFolio, back to top">
          <Wordmark tone="cream" />
        </a>

        <ul className="hidden items-center gap-7 md:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a href={link.href} className="text-[15px] font-medium text-cream/80 transition-colors hover:text-cream">
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1">
          {WEB_APPS ? (
            <button
              ref={appsButtonRef}
              type="button"
              aria-expanded={open === 'apps'}
              aria-controls={appsId}
              onClick={() => setOpen(open === 'apps' ? null : 'apps')}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-cream px-4 text-sm font-semibold text-forest transition-colors hover:bg-sage sm:px-5"
            >
              Open the app
              <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" className={open === 'apps' ? 'rotate-180' : ''}>
                <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null}
          <button
            ref={linksButtonRef}
            type="button"
            className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-cream/10 md:hidden"
            onClick={() => setOpen(open === 'links' ? null : 'links')}
            aria-expanded={open === 'links'}
            aria-controls={linksId}
            aria-label={open === 'links' ? 'Close menu' : 'Open menu'}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open === 'links' ? <path d="M4 4l12 12M16 4L4 16" /> : <path d="M3 6h14M3 14h14" />}
            </svg>
          </button>
        </div>

        {WEB_APPS ? (
          <ul
            id={appsId}
            hidden={open !== 'apps'}
            className="absolute right-5 top-full mt-1 w-72 rounded-2xl bg-white p-2 text-charcoal shadow-lift ring-1 ring-forest/10 sm:right-8"
          >
            {apps.map(({ app, label, hint }) => (
              <li key={app}>
                <a href={WEB_APPS?.[app]} className="block rounded-xl px-4 py-3 transition-colors hover:bg-sage-soft">
                  <span className="block font-display text-base font-bold text-forest">{label}</span>
                  <span className="block text-sm text-muted">{hint}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </nav>

      <ul id={linksId} hidden={open !== 'links'} className="border-t border-cream/15 px-5 pb-5 pt-2 md:hidden">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className="block rounded-lg px-2 py-3 text-base font-medium hover:bg-cream/10" onClick={() => setOpen(null)}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </header>
  );
}
