import type { ReactNode } from 'react';

/** The page's one content width, so every section's edges line up. */
export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-5 sm:px-8 ${className}`}>{children}</div>;
}

/** A section's h2 and the line or two under it. `id` lets the section be labelled by it. */
export function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="max-w-2xl">
      <h2 id={id} className="text-balance font-display text-3xl font-bold leading-[1.12] tracking-tight text-forest sm:text-[2.75rem]">
        {title}
      </h2>
      {children ? <p className="text-pretty mt-4 text-lg leading-8 text-charcoal/80">{children}</p> : null}
    </div>
  );
}
