import { Container, SectionHeading } from '@/components/ui';

/* No testimonials, user counts or ratings until real ones exist: this says how it works instead. */
const principles = [
  {
    title: 'Plans come from the coach',
    body: 'The coach decides every workout and meal. The app gives no medical, diet or training advice of its own.',
  },
  {
    title: 'Private between the two of you',
    body: 'Only the client and their current coach see check-ins, weight and photos. Coaches are listed in Explore only if they choose to be.',
  },
  {
    title: 'WhatsApp stays for talking',
    body: 'The apps link straight to the chat you already have. CoachFolio keeps the plans and progress out of it.',
  },
];

export function TrustSection() {
  return (
    <section aria-labelledby="trust-title" className="pt-20 sm:pt-28">
      <Container>
        <SectionHeading id="trust-title" title="Built to support the coach, not replace them." />
        <ul className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
          {principles.map((principle) => (
            <li key={principle.title}>
              <h3 className="font-display text-xl font-bold text-forest">{principle.title}</h3>
              <p className="text-pretty mt-2 text-base leading-7 text-charcoal/85">{principle.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
