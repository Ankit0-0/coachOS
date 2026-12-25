import type { ReactNode } from 'react';

import { MonthPanel, PaymentPanel, PlanPanel, RosterPanel, SessionsPanel } from '@/components/mockups/coach-panels';
import { Container, SectionHeading } from '@/components/ui';

/** A coach's day, hour by hour, each hour with the screen that handles it. */
const day: { time: string; hour: string; title: string; body: string; panel: ReactNode; wide?: boolean }[] = [
  {
    time: '07:00',
    hour: '7 am',
    title: 'See who needs you first',
    body: 'A red dot marks anyone who has gone quiet, has no plan, owes a fee or is due to renew. They go to the top of your roster, and their page tells you why.',
    panel: <RosterPanel />,
  },
  {
    time: '11:00',
    hour: '11 am',
    title: 'Change a plan once',
    body: 'Edit a workout or diet plan and every client on it sees the new version in their app. When only one of them needs something different, customise the plan for that client.',
    panel: <PlanPanel />,
  },
  {
    time: '14:00',
    hour: '2 pm',
    title: 'Confirm a fee',
    body: 'Set the fee and add your UPI ID. Your client pays you directly and taps “I’ve paid”, and you confirm once it lands. The money never passes through CoachFolio.',
    panel: <PaymentPanel />,
  },
  {
    time: '18:00',
    hour: '6 pm',
    title: 'Take the evening class',
    body: 'Book one-off calls and weekly classes with one client or several. Each session shows up in their app too.',
    panel: <SessionsPanel />,
  },
  {
    time: '21:00',
    hour: '9 pm',
    title: 'Look back over a client’s month',
    body: 'Green rings are workouts, orange rings are meals, filled by how much they did. Weight, photos and set-by-set comments are on the same page.',
    panel: <MonthPanel />,
    wide: true,
  },
];

export function CoachingDaySection() {
  return (
    <section id="for-coaches" aria-labelledby="for-coaches-title" className="bg-white py-20 sm:py-28">
      <Container>
        <SectionHeading id="for-coaches-title" title="Your coaching day, in one app.">
          The same jobs you do now, from the first check-in to the last review, each with its own screen.
        </SectionHeading>

        {/* Laid out like a calendar's day view: the hour in the margin, a rule running from it. */}
        <ol className="mt-14 sm:mt-20">
          {day.map((entry) => (
            <li key={entry.time} className="group grid md:grid-cols-[5.5rem_1fr]">
              <time dateTime={entry.time} className="font-display text-lg font-bold leading-none text-terracotta-deep md:-translate-y-1/2 md:self-start">
                {entry.hour}
              </time>
              <div
                className={`mt-3 grid gap-7 border-t border-forest/20 pb-16 pt-7 group-last:pb-0 md:mt-0 md:pb-20 md:pt-9 md:group-last:pb-0 ${
                  entry.wide ? '' : 'lg:grid-cols-[1fr_1.1fr] lg:gap-14'
                }`}
              >
                <div className={entry.wide ? 'max-w-xl' : ''}>
                  <h3 className="text-balance font-display text-2xl font-bold leading-tight tracking-tight text-forest sm:text-[1.75rem]">{entry.title}</h3>
                  <p className="text-pretty mt-3 text-[17px] leading-7 text-charcoal/80">{entry.body}</p>
                </div>
                {entry.panel}
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
