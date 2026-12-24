import type { Metadata } from 'next';

import { EmailLink, LegalList, LegalPage, LegalSection } from '@/components/legal-page';
import { LEGAL_LOCATION, LEGAL_OPERATOR, LEGAL_UPDATED } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Privacy policy — CoachFolio',
  description: 'What CoachFolio collects, why, who can see it, and how to delete it.',
  alternates: { canonical: '/privacy/' },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      updated={LEGAL_UPDATED}
      intro={
        <p>
          CoachFolio is two apps: <strong>CoachFolio Client</strong> for people being coached, and <strong>CoachFolio Coach</strong> for
          fitness coaches. CoachFolio is run by {LEGAL_OPERATOR}, {LEGAL_LOCATION} (“we”, “us”), who is responsible for
          your personal data under India’s Digital Personal Data Protection Act, 2023. This page explains what we collect
          in the apps and on this website, why, who can see it, and how to delete it. We don’t sell your data, show ads,
          or track you across other apps and websites.
        </p>
      }
    >
      <LegalSection title="What we collect">
        <LegalList
          items={[
            <>
              <strong>Your account:</strong> name, email address, and a securely hashed password. If you sign in with
              Google or Apple, we receive your name, email address and an account identifier from them. Apple may give
              us a private relay address instead of your real one.
            </>,
            <>
              <strong>Your confirmations:</strong> that you confirmed you are 18 or older, and whether you have allowed
              AI features, with the date of each.
            </>,
            <>
              <strong>Your profile:</strong> what you choose to add, such as a phone number, profile photo, height,
              starting weight, goals and diet preference (clients), or a bio, specialties, years of experience, a UPI ID
              for receiving payments, and whether to be listed in Explore (coaches).
            </>,
            <>
              <strong>Your coaching:</strong> workout and diet plans, the sets and meals you tick off and the weights
              and reps you log, weigh-ins, progress and meal photos, calories and macros (those your coach plans, and
              estimates of what you ate), comments you leave for your coach, the classes and calls a coach schedules
              and who is on them, invites, requests to a coach, call requests you send a coach (the day, your message
              and the phone number you share with them), ratings you give your coach (your comment is seen only by
              that coach), subscription dates, and each period’s fee and whether it was paid, with any UPI reference
              you give. We never see or store bank or card details: payments happen
              in your own UPI app.
            </>,
            <>
              <strong>Files a coach imports:</strong> a PDF, image or spreadsheet that a coach chooses to turn into a
              plan.
            </>,
            <>
              <strong>Your device:</strong> a push notification token, so we can send notifications you’ve allowed,
              and your reminder choices, which stay on the phone.
            </>,
            <>
              <strong>Crash reports:</strong> when an app or our server fails, a report with technical details (device
              model, operating system, app version, the screen you were on). Passwords, tokens and request bodies are
              removed before a report is sent.
            </>,
            <>
              <strong>Early access list:</strong> if you join it on this website, your email address and phone type.
            </>,
          ]}
        />
        <p>
          Weight, photos, meals and workout logs are health and fitness information. We use them only to run CoachFolio
          for you and the coach you choose to work with.
        </p>
      </LegalSection>

      <LegalSection title="Why we use it">
        <LegalList
          items={[
            'To run your account, sign you in, and confirm that users are adults.',
            'To show your plans and progress to you, and to the coach you are working with.',
            'To estimate calories and macros from meal photos, and to read plans that coaches import, only if you have allowed AI features.',
            'To send the notifications you have allowed, such as a new invite, a new plan, or a subscription about to end.',
            'To send a password reset code when you ask for one.',
            'To find and fix errors, and to keep CoachFolio secure (for example, limiting repeated sign-in attempts).',
          ]}
        />
      </LegalSection>

      <LegalSection title="AI features">
        <p>Some features use an AI service, and only after you allow it in the app:</p>
        <LegalList
          items={[
            <>
              <strong>Meal estimates</strong> (Client app): when you add a photo of a meal, we send the photo and the
              foods your coach planned for that meal, and get back an estimate of how much you ate. You and your coach
              see the estimate.
            </>,
            <>
              <strong>Plan import</strong> (Coach app): when a coach imports a plan from a file, we send that file so the
              plan can be read into the plan builder. The file is deleted from our storage once it has been read.
            </>,
            <>
              <strong>Reading amounts</strong> (Coach app): when a coach writes a meal we can’t read ourselves, such as
              “1 katori dal”, we send that text to work out the amounts.
            </>,
          ]}
        />
        <p>
          The AI service is Gemini, provided by Google. We don’t send your name, email address, phone number or account
          details with these requests. Google’s handling of this content is governed by its Gemini API terms. You can
          turn AI features off at any time in Profile; we then stop sending anything to the AI service. Estimates are
          approximate and are not medical or nutrition advice.
        </p>
      </LegalSection>

      <LegalSection title="Who can see it">
        <LegalList
          items={[
            <>
              <strong>Your coach</strong> sees your profile, plans, check-ins, meal estimates, comments, weigh-ins and
              photos while you are their client, and your phone number if you added one. You see your coach’s profile
              and phone number, and on Android and the web their UPI ID.
            </>,
            <>
              <strong>A coach you ask for a call</strong> sees your name, the day you picked, your message and the
              phone number you shared for it, even if they don’t become your coach.
            </>,
            <>
              <strong>Clients browsing Explore</strong> see a coach’s public profile (name, photo, bio, specialties,
              experience, the certifications and languages they list, and their average star rating once three
              clients have rated them) only if the coach chose to be listed. Rating comments are never public.
            </>,
            <>
              <strong>CoachFolio administrators</strong> review coach accounts before they can take on clients.
            </>,
            <>
              <strong>Service providers</strong> that run CoachFolio for us and process data only on our instructions:
              hosting (Render), database hosting (Aiven), photo and file storage (Amazon Web Services), email (Resend),
              push notifications (Expo, through Apple and Google), sign-in (Google, Apple), AI features (Google, through
              the Gemini API) and crash reporting (Sentry). Some of them store or process data on servers outside India.
            </>,
          ]}
        />
        <p>We share data with others only if the law requires it.</p>
      </LegalSection>

      <LegalSection title="How long we keep it, and deleting it">
        <p>
          We keep your data while your account exists. You can delete your account at any time in the app: open{' '}
          <strong>Profile</strong>, then <strong>Delete account</strong>. That removes your account, profile, plans you
          wrote, check-ins, comments, weigh-ins, photos and notification tokens straight away, and if you signed in with
          Apple, we ask Apple to revoke CoachFolio’s access. Copies may remain in our providers’ routine backups for a
          limited time until they are overwritten.
        </p>
        <p>
          If a coach deletes a plan that clients have already used, we keep it hidden so those clients’ history stays
          intact. It is removed when the coach deletes their account.
        </p>
        <p>
          If you can’t use the app, see <a href="/delete-account/" className="font-semibold text-terracotta-deep underline underline-offset-2">how to ask us to delete your account</a>.
        </p>
      </LegalSection>

      <LegalSection title="Your rights and choices">
        <LegalList
          items={[
            'See and edit your profile in the app at any time.',
            'Turn AI features, notifications and reminders off in the app or in your phone’s settings.',
            'Remove a photo, or delete your whole account.',
            <>
              Ask us for a summary of your data and who we have shared it with, or to correct, complete, update or erase
              it, by emailing <EmailLink subject="My CoachFolio data" />.
            </>,
            'Withdraw your consent: for AI features in Profile, and for everything else by deleting your account.',
            'Nominate someone to use these rights for you if you die or become unable to.',
          ]}
        />
        <p>
          <strong>Grievances:</strong> write to our grievance officer, {LEGAL_OPERATOR}, at <EmailLink subject="Grievance" />.
          We will reply within the time the law sets. If you are not satisfied with our answer, you can complain to the
          Data Protection Board of India.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Data travels over encrypted connections. Passwords are stored only as salted hashes, photos and files are
          private and shared only through short-lived links, and sign-in attempts are rate limited. No system is
          perfectly secure, so please use a strong password. If a breach affects your data, we will tell you and the
          Data Protection Board of India as the law requires.
        </p>
      </LegalSection>

      <LegalSection title="Age">
        <p>
          CoachFolio is only for people 18 and over, and you confirm your age when you sign up. We don’t knowingly
          collect data from anyone under 18; if we learn that we have, we delete the account.
        </p>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>
          If we change this policy, we’ll update the date at the top, and tell you in the app if the change matters.
          Questions? Email <EmailLink subject="Privacy question" />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
