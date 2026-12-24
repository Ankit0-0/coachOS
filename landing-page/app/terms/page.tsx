import type { Metadata } from 'next';

import { EmailLink, LegalList, LegalPage, LegalSection } from '@/components/legal-page';
import { LEGAL_COURTS, LEGAL_OPERATOR, LEGAL_UPDATED } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Terms of use — CoachFolio',
  description: 'The rules for using the CoachFolio apps.',
  alternates: { canonical: '/terms/' },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of use"
      updated={LEGAL_UPDATED}
      intro={
        <p>
          These terms are an agreement between you and {LEGAL_OPERATOR} (“CoachFolio”, “we”), who runs the CoachFolio
          Client and CoachFolio Coach apps and this website. By creating an account you agree to them and to our{' '}
          <a href="/privacy/" className="font-semibold text-terracotta-deep underline underline-offset-2">privacy policy</a>.
        </p>
      }
    >
      <LegalSection title="What CoachFolio is">
        <p>
          CoachFolio is a tool that helps fitness coaches share workout and diet plans with their clients and follow their
          progress. Coaches are independent: they are not employed by CoachFolio, and we don’t check their
          qualifications beyond reviewing their account before they can take on clients. Coaches are responsible for the
          plans and advice they give.
        </p>
      </LegalSection>

      <LegalSection title="Not medical advice">
        <p>
          Nothing in CoachFolio is medical advice. Talk to a doctor before starting a new exercise or diet programme,
          especially if you have a health condition, are pregnant, or are injured. Stop and seek help if anything feels
          wrong. Calorie and macro numbers, including AI estimates, are approximate.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <LegalList
          items={[
            'You must be 18 or older and give accurate details.',
            'Keep your password to yourself; you are responsible for what happens in your account.',
            'You can delete your account at any time in the app, under Profile → Delete account.',
          ]}
        />
      </LegalSection>

      <LegalSection title="AI features">
        <p>
          Meal estimates and plan import use an AI service and are optional. You can turn them on or off in Profile.
          Their results can be wrong, so check them. A coach reviews an imported plan before saving it and is
          responsible for it.
        </p>
      </LegalSection>

      <LegalSection title="Coaches and clients">
        <p>
          The coaching arrangement, including any fee, is between the coach and the client. CoachFolio does not take,
          hold or process payments and is not a party to that arrangement: a client pays the coach directly from their
          own UPI app, and the paid and unpaid markers, reminders and receipts in the app are a record for the two of
          you. Questions about a payment go to the other person, and to your bank or UPI app.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <LegalList
          items={[
            'Don’t upload anything unlawful, hateful, sexually explicit, or that you don’t have the right to share.',
            'Don’t harass other people or misuse their information.',
            'Don’t try to break, overload, or get around the security of the service.',
          ]}
        />
        <p>We may suspend or remove accounts that break these rules.</p>
      </LegalSection>

      <LegalSection title="Your content">
        <p>
          You own what you put into CoachFolio: plans, photos, comments. You let us store it and show it to the people it is
          shared with, only to run the service. Deleting your account deletes it.
        </p>
      </LegalSection>

      <LegalSection title="Ending your use">
        <p>
          You can stop using CoachFolio at any time by deleting your account. We may suspend or close an account that
          breaks these terms, and we may stop offering CoachFolio; where we reasonably can, we’ll tell you first so you
          can keep a copy of what matters to you.
        </p>
      </LegalSection>

      <LegalSection title="The service">
        <p>
          We work to keep CoachFolio running and your data safe, but the service is provided as it is, without guarantees
          that it will always be available or error-free. As far as the law allows, CoachFolio is not liable for indirect
          losses, or for results of following a plan.
        </p>
      </LegalSection>

      <LegalSection title="Law and disputes">
        <p>
          These terms are governed by the laws of India. If a dispute can’t be settled by talking to us first at{' '}
          <EmailLink subject="CoachFolio terms" />, the courts at {LEGAL_COURTS} have jurisdiction.
        </p>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>
          We may update these terms; the date at the top shows when. If a change matters, we’ll tell you in the app
          first. Questions? Email <EmailLink subject="CoachFolio terms" />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
