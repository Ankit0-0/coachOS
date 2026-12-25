import { Container, SectionHeading } from '@/components/ui';

const faqs = [
  {
    q: 'What is CoachFolio?',
    a: 'A pair of apps for online fitness coaching. Coaches use one to manage clients, assign workout and diet plans, review check-ins and keep track of fees. Clients use the other to follow the day’s plan and log what they did.',
  },
  {
    q: 'Is there an Android or iPhone app?',
    a: 'Not in the app stores yet. Until then, the coach app and the client app both run in your browser, on a phone or a computer, and you sign in with the same account.',
  },
  {
    q: 'Can any coach sign up?',
    a: 'Any coach aged 18 or over can create an account. We review each new coach account before it can invite clients or assign plans, and you can fill in your profile while you wait. Clients must be 18 or over too.',
  },
  {
    q: 'How do coaches and clients connect?',
    a: 'The coach invites a client by email, or accepts a request the client sent from Explore, then assigns a workout and a diet plan. From then on the client sees each day of the plan, and the coach sees what they logged.',
  },
  {
    q: 'How do fees work?',
    a: 'The coach sets a fee for each subscription period and adds their own UPI ID. The client pays the coach directly, marks it as paid in the app, and the coach confirms it. CoachFolio keeps the record and never handles the money.',
  },
  {
    q: 'I don’t have a coach yet. Can I still use it?',
    a: 'Plans in CoachFolio come from a coach, so you’ll need one to follow a plan. The client app’s Explore tab lists coaches who have chosen to be found, and you can send a request to any of them.',
  },
  {
    q: 'Does CoachFolio replace my coach or give medical advice?',
    a: 'No. Every plan you follow is chosen by your coach, and the app doesn’t give medical, diet or training advice of its own. If you have a health condition, speak to a doctor before starting a new programme.',
  },
  {
    q: 'Do I have to stop using WhatsApp?',
    a: 'No. Most coaching conversations will still happen there, and the client app links straight to your coach’s WhatsApp. CoachFolio just keeps plans, check-ins and progress out of the chat.',
  },
];

export function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="py-20 sm:py-28">
      <Container className="grid gap-8 lg:grid-cols-[1fr_1.8fr] lg:gap-16">
        <SectionHeading id="faq-title" title="Questions" />

        <div className="divide-y divide-forest/15 border-y border-forest/15">
          {faqs.map((faq) => (
            <details key={faq.q} className="faq-item">
              <summary className="flex cursor-pointer items-center justify-between gap-6 py-5 font-display text-lg font-bold text-forest">
                {faq.q}
                <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true" className="faq-icon mr-1 shrink-0">
                  <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </summary>
              <p className="text-pretty max-w-2xl pb-6 pr-10 text-base leading-7 text-charcoal/85">{faq.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
