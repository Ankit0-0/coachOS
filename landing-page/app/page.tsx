import type { Metadata } from 'next';

import { Footer } from '@/components/footer';
import { Navbar } from '@/components/navbar';
import { CoachingDaySection } from '@/components/sections/coaching-day';
import { FaqSection } from '@/components/sections/faq';
import { ForClientsSection } from '@/components/sections/for-clients';
import { GetStartedSection } from '@/components/sections/get-started';
import { Hero } from '@/components/sections/hero';
import { ProblemSection } from '@/components/sections/problem';
import { TrustSection } from '@/components/sections/trust';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

export default function HomePage() {
  return (
    <>
      <Navbar />
      <main id="main">
        <Hero />
        <ProblemSection />
        <CoachingDaySection />
        <ForClientsSection />
        <TrustSection />
        <FaqSection />
        <GetStartedSection />
      </main>
      <Footer />
    </>
  );
}
