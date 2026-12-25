import { AppLink } from '@/components/app-link';
import { Container, SectionHeading } from '@/components/ui';

const paths = [
  {
    app: 'coach' as const,
    title: 'If you coach',
    steps: [
      'Create your coach account. We review new coaches, so fill in your profile while you wait.',
      'Write a workout or diet plan, or start from one of the starter plans.',
      'Invite a client by email and assign the plan.',
    ],
  },
  {
    app: 'client' as const,
    title: 'If you train with a coach',
    steps: [
      'Create your client account with the email your coach has for you.',
      'Accept your coach’s invite. No coach yet? Send a request to one in Explore.',
      'Once your coach assigns a plan, today’s workout and meals are on Home.',
    ],
  },
];

export function GetStartedSection() {
  return (
    <section id="get-started" aria-labelledby="get-started-title" className="bg-sage py-20 sm:py-28">
      <Container>
        <SectionHeading id="get-started-title" title="Get started in your browser." />

        <div className="mt-12 grid gap-14 md:grid-cols-2 md:gap-0 md:divide-x md:divide-forest/20">
          {paths.map((path) => (
            <div key={path.app} className="flex flex-col items-start md:first:pr-12 md:last:pl-12">
              <h3 className="font-display text-2xl font-bold tracking-tight text-forest">{path.title}</h3>
              <ol className="mb-8 mt-5 flex-1 space-y-4">
                {path.steps.map((step, index) => (
                  <li key={step} className="flex gap-4 text-[17px] leading-7 text-charcoal/90">
                    <span className="w-4 shrink-0 font-display font-bold text-terracotta-deep">{index + 1}</span>
                    <span className="text-pretty">{step}</span>
                  </li>
                ))}
              </ol>
              <AppLink app={path.app} variant="forest" className="w-full sm:w-auto" />
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
