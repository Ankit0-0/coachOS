import { WEB_APPS } from '@/lib/web-apps';

const variants = {
  /** On a light background. */
  forest: 'bg-forest text-cream hover:bg-forest-deep',
  /** On forest: the main action, and the one beside it. */
  cream: 'bg-cream text-forest hover:bg-sage',
  outline: 'text-cream ring-2 ring-inset ring-cream/40 hover:bg-cream/10 hover:ring-cream/70',
};

/**
 * "Open the coach app" or "Open the client app": the page's only call to
 * action. Renders nothing until both web-app URLs are set (lib/web-apps.ts).
 */
export function AppLink({ app, variant, className = '' }: { app: 'coach' | 'client'; variant: keyof typeof variants; className?: string }) {
  if (!WEB_APPS) return null;
  return (
    <a
      href={WEB_APPS[app]}
      className={`inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full px-6 py-3 text-base font-semibold transition-colors ${variants[variant]} ${className}`}
    >
      Open the {app} app
    </a>
  );
}
