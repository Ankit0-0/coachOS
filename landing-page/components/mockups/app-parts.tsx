import type { ReactNode } from 'react';

/*
  The apps' own building blocks (cards, rows, chips, buttons), sized in em so
  they scale with whatever holds them: a phone screen or an AppPanel.
*/

/** An outer card: `surface` on the page, radius xl, the apps' card shadow. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-[1.5em] border border-app-border bg-app-surface shadow-[0_0.06em_0.15em_rgba(24,59,50,0.06),0_0.5em_1.5em_-0.8em_rgba(24,59,50,0.18)] ${className}`}
    >
      {children}
    </div>
  );
}

/** The cream tray inside a card that holds rows. */
export function Inset({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[1.25em] bg-app-inset p-[0.6em] ${className}`}>{children}</div>;
}

/** A white row inside an inset tray. */
export function Row({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[0.9em] border border-app-border bg-app-surface ${className}`}>{children}</div>;
}

export function ScreenTitle({ children }: { children: ReactNode }) {
  return <p className="mt-[0.5em] font-display text-[1.8em] font-bold leading-tight tracking-tight text-app-heading">{children}</p>;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-[0.55em] mt-[1.2em] flex items-center justify-between">
      <p className="font-display text-[1.2em] font-bold text-app-heading">{children}</p>
      {aside}
    </div>
  );
}

export type ChipTone = 'green' | 'warm' | 'neutral';

export function Chip({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: ChipTone; className?: string }) {
  const tones: Record<ChipTone, string> = {
    green: 'bg-app-chip text-app-chip-text',
    warm: 'bg-app-warm text-app-warm-text',
    neutral: 'bg-app-neutral text-app-neutral-text',
  };
  return (
    <span className={`whitespace-nowrap rounded-full px-[0.75em] py-[0.3em] text-[0.78em] font-medium ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Button({ children, variant = 'primary', className = '' }: { children: ReactNode; variant?: 'primary' | 'outline'; className?: string }) {
  return (
    <span
      className={`flex items-center justify-center rounded-[0.9em] px-[1em] py-[0.6em] text-[0.9em] font-semibold ${
        variant === 'primary' ? 'bg-app-primary text-app-on-primary' : 'border border-app-border bg-app-surface text-app-text'
      } ${className}`}
    >
      {children}
    </span>
  );
}

export function Progress({ percent, color }: { percent: number; color: string }) {
  return (
    <div className="h-[0.4em] overflow-hidden rounded-full bg-app-chart-empty">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Chevron({ direction = 'right', className = 'text-app-muted' }: { direction?: 'right' | 'left'; className?: string }) {
  return (
    <svg viewBox="0 0 8 14" className={`h-[0.7em] w-auto shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={direction === 'right' ? 'M1.5 1.5L6.5 7l-5 5.5' : 'M6.5 1.5L1.5 7l5 5.5'} />
    </svg>
  );
}

/** The round back button and title of a pushed screen (DetailHeader in the apps). */
export function DetailHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mt-[0.4em] flex items-center gap-[0.8em]">
      <span className="flex h-[2.7em] w-[2.7em] shrink-0 items-center justify-center rounded-full border border-app-border bg-app-surface">
        <Chevron direction="left" className="text-app-text" />
      </span>
      <div className="min-w-0">
        <p className="truncate font-display text-[1.6em] font-bold leading-tight tracking-tight text-app-heading">{title}</p>
        <p className="truncate text-[0.88em] text-app-secondary">{subtitle}</p>
      </div>
    </div>
  );
}
