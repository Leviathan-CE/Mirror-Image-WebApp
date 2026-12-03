/**
 * Public privacy notice for Mirror Image.
 *
 * Keep aligned with real collection: mi_session, localStorage prefs,
 * Stripe/Google/Resend, first-party admin analytics. Lawyer review still
 * recommended for BC PIPA / cross-border processors.
 */

import { Link } from "react-router-dom"

import { sharedImages } from "@/assets"
import { PRIVACY_CONTACT_EMAIL } from "@/lib/privacy"
import { ROUTES } from "@/lib/route"

const LAST_UPDATED = "3 December 2026"

export function PrivacyPage() {
  return (
    <section
      className={
        "relative min-h-screen bg-cover bg-center bg-no-repeat "
        + "px-4 py-12 sm:px-6 lg:px-8"
      }
      style={{ backgroundImage: `url(${sharedImages.ZONE_BACKGROUND})` }}
    >
      <div className="absolute inset-0 bg-black/75" aria-hidden />
      <article className="relative z-10 mx-auto w-full max-w-3xl pt-16 text-cyan-50">
        <p className="font-buahs93 text-xs tracking-widest text-cyan-400/70">
          MIRROR IMAGE
        </p>
        <h1 className="font-glitch mt-1 text-3xl text-cyan-300 sm:text-4xl">
          PRIVACY POLICY
        </h1>
        <p className="mt-2 font-mono text-xs text-cyan-300/60">
          Last updated {LAST_UPDATED}
        </p>
        <p className="mt-4 text-sm leading-relaxed text-cyan-100/80">
          Mirror Image is a commercial card-game site operated from British
          Columbia, Canada. This notice describes personal information we
          collect, why we use it, who helps us process it, and how to reach
          us. It is meant for users in Canada and elsewhere who use the
          site. Questions, access, and correction requests:{" "}
          <a
            className="text-cyan-200 underline underline-offset-2"
            href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
          >
            {PRIVACY_CONTACT_EMAIL}
          </a>
          . You may also contact the Office of the Information and Privacy
          Commissioner for British Columbia.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          SCOPE
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          This policy covers the Mirror Image website, account, deck
          tools, playtester, billing, and related emails. Google and Stripe
          have their own policies for data they control as separate
          services.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          WHAT WE COLLECT
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            <span className="text-cyan-100">Account:</span> username,
            email, password hash (we do not store plain passwords), email
            verification status, role, and linked Google sign-in subject
            when you use Google.
          </li>
          <li>
            <span className="text-cyan-100">Content you create:</span>{" "}
            decks, tags, descriptions, visibility (public/private), and
            related deck data needed to run the product.
          </li>
          <li>
            <span className="text-cyan-100">Preferences:</span> library
            and deck display settings, and in-app notification choices.
            These may be stored in your browser (localStorage) and, when
            you are logged in, synced to your account.
          </li>
          <li>
            <span className="text-cyan-100">Communications:</span>{" "}
            optional mailing-list or update email if you opt in; account
            email such as verification and password reset.
          </li>
          <li>
            <span className="text-cyan-100">Billing:</span> subscription
            and print-purchase status from Stripe (for example plan,
            status, period end, customer/subscription ids). We do not
            store full card numbers.
          </li>
          <li>
            <span className="text-cyan-100">Session cookie:</span>{" "}
            first-party cookie keeps
            you signed in. Page scripts cannot read the token.
          </li>
          <li>
            <span className="text-cyan-100">Service analytics:</span>{" "}
            first-party counts such as request activity and last-seen for
            operating and securing the site. These are not sold as
            advertising profiles and do not store the text of your decks.
          </li>
          <li>
            <span className="text-cyan-100">Play sessions:</span>{" "}
            short-lived playtester / match state needed to run a game
            between participants.
          </li>
        </ul>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          COOKIES AND SIMILAR STORAGE
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          We use the <span className="font-mono">mi_session</span> cookie
          only to authenticate you. That cookie is required for logged-in
          features. We do not currently set third-party advertising
          cookies. Browser localStorage may hold UI preferences on your
          device. Clearing site data signs you out and may reset local
          prefs until they sync again.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          WHY WE USE IT
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>Create, secure, and recover accounts.</li>
          <li>Provide decks, library, playtester, and related features.</li>
          <li>Process subscriptions and print unlocks through Stripe.</li>
          <li>Send transactional email and, only if you opt in, updates.</li>
          <li>Prevent abuse, debug outages, and improve reliability.</li>
          <li>Respond to support and privacy requests.</li>
        </ul>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          Creating an account and using the service is how you consent to
          processing needed to run Mirror Image. Marketing email stays off
          until you opt in. You can change in-app notification settings in
          your account.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          SHARING AND PROCESSORS
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          We do not sell your personal information. We share data with
          processors only as needed to run the service:
        </p>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            Application database — hosted in Canada (account, decks, and
            related app records we store ourselves).
          </li>
          <li>Stripe — payments and subscription state (may process outside Canada).</li>
          <li>Google — Google sign-in when you choose that option (may process outside Canada).</li>
          <li>
            Resend (United States) — account and optional mailing-list
            email (address and message content).
          </li>
          <li>
            Other infrastructure we use to serve the site (for example CDN
            or edge hosting) may handle requests outside Canada even when
            the database stays in Canada.
          </li>
        </ul>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          If you make a deck public, its listed content is visible to
          other users as designed. Do not put secrets in public deck
          text.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          YOUR CHOICES
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            Unsubscribe links remove that mailing-list address; we do not
            keep a leftover marketing row for that email.
          </li>
          <li>
            Account settings can export a JSON copy of profile,
            preferences, linked sign-in providers, and subscription
            status.
          </li>
          <li>
            Deleting your account cancels Stripe access we manage for
            you, removes decks you alone own, removes the account, and
            deletes a mailing-list row that matches the account email.
          </li>
          <li>
            Email {PRIVACY_CONTACT_EMAIL} to access, correct, or ask
            about your information.
          </li>
        </ul>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          RETENTION
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          Account data stays while the account is open. After delete, the
          account and matching mailing-list email are removed. Paid print
          unlocks expire and are then removed per product rules. First-party
          admin activity charts keep aggregate counts, not deck contents.
          Backups may lag briefly after delete.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          SECURITY
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          We use industry-typical protections such as hashed passwords,
          https in production, and httpOnly session cookies. No method of
          transmission or storage is perfectly secure.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          CHILDREN
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          The service is not directed at children under 13. If you believe
          we hold data from a child under 13, contact us and we will
          delete it.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          CHANGES
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          We may update this notice when the product or law requires it.
          The “Last updated” date above will change. Material changes may
          also be called out in-product or by email when appropriate.
        </p>

        <p className="mt-8 text-sm text-cyan-100/70">
          See also the{" "}
          <Link
            to={ROUTES.TERMS}
            className="text-cyan-200 underline underline-offset-2"
          >
            Terms
          </Link>
          .
        </p>
      </article>
    </section>
  )
}
