import { AppLink } from '@/components/app-link';
import { ClientTodayScreen, CoachClientsScreen } from '@/components/mockups/app-screens';
import { Container } from '@/components/ui';
import { WEB_APPS } from '@/lib/web-apps';

export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="overflow-hidden bg-forest text-cream">
      <Container className="grid gap-12 pt-12 sm:pt-16 lg:grid-cols-[1fr_auto] lg:gap-12 lg:pt-16">
        <div className="lg:pb-24 lg:pt-16">
          <h1
            id="hero-title"
            className="text-balance font-display text-[2.9rem] font-extrabold leading-[1.02] tracking-[-0.03em] sm:text-7xl lg:text-[4.5rem] xl:text-[5.1rem]"
          >
            Coaching, without the chaos.
          </h1>
          <p className="text-pretty mt-6 max-w-lg text-lg leading-8 text-cream/85 sm:text-xl sm:leading-9">
            Keep every client’s plans, check-ins, progress and fees in one app. Your clients get their own, with
            today’s workout and meals ready to tick off.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <AppLink app="coach" variant="cream" />
            <AppLink app="client" variant="outline" />
          </div>
          <p className="mt-5 max-w-md text-sm leading-6 text-cream/75">
            {WEB_APPS ? 'Both apps run in your browser, on a phone or a computer. ' : ''}
            The Android and iPhone apps aren’t in the app stores yet.
          </p>
        </div>

        {/* The coach's roster and the client's day, running off the bottom of the section. */}
        <div className="mx-auto flex h-[25rem] w-full max-w-[34rem] items-start justify-center gap-4 sm:h-[36rem] sm:gap-6 lg:mx-0 lg:h-[38rem] lg:w-auto lg:max-w-none">
          <figure className="rise-in w-1/2 max-w-[300px] lg:w-[250px] xl:w-[290px]">
            <figcaption className="mb-3 text-center text-sm font-semibold text-cream/85">Coach app</figcaption>
            <CoachClientsScreen />
          </figure>
          <figure className="rise-in mt-14 w-1/2 max-w-[300px] sm:mt-20 lg:w-[250px] xl:w-[290px]" style={{ animationDelay: '0.12s' }}>
            <figcaption className="mb-3 text-center text-sm font-semibold text-cream/85">Client app</figcaption>
            <ClientTodayScreen />
          </figure>
        </div>
      </Container>
    </section>
  );
}
