import type { ReactNode } from 'react';

import { ClientDietScreen, ClientTodayScreen, ClientWorkoutScreen } from '@/components/mockups/app-screens';
import { Container, SectionHeading } from '@/components/ui';

const screens: { title: string; body: string; screen: ReactNode }[] = [
  {
    title: 'Today, already open',
    body: 'The day’s workout and meals are on the first screen, just as you planned them.',
    screen: <ClientTodayScreen />,
  },
  {
    title: 'Every set logged',
    body: 'They enter weight and reps, see what they lifted last time, and can leave you a comment on any set.',
    screen: <ClientWorkoutScreen />,
  },
  {
    title: 'Meals ticked off',
    body: 'When your plan has the numbers, a ring shows the protein, carbs and fat they’ve eaten so far.',
    screen: <ClientDietScreen />,
  },
];

export function ForClientsSection() {
  return (
    <section id="for-clients" aria-labelledby="for-clients-title" className="bg-sage py-20 sm:py-28">
      <Container>
        <SectionHeading id="for-clients-title" title="Your clients always know what today looks like.">
          They open their own app, do the day and log it. You see it as soon as they save.
        </SectionHeading>

        <ul className="mt-14 grid gap-14 md:grid-cols-3 md:gap-8 lg:gap-14">
          {screens.map((entry) => (
            <li key={entry.title}>
              <div className="mx-auto max-w-[300px] md:max-w-none">{entry.screen}</div>
              <h3 className="mt-7 font-display text-xl font-bold text-forest">{entry.title}</h3>
              <p className="text-pretty mt-2 text-base leading-7 text-charcoal/85">{entry.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
