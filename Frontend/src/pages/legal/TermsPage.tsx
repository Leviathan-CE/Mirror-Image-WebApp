/**
 * Public terms of use for Mirror Image.
 *
 * Product-aligned house rules — not a substitute for counsel review.
 */

import { Link } from "react-router-dom"

import { sharedImages } from "@/assets"
import { PRIVACY_CONTACT_EMAIL } from "@/lib/privacy"
import { ROUTES } from "@/lib/route"

const LAST_UPDATED = "3 December 2026"

export function TermsPage() {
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
          TERMS OF USE
        </h1>
        <p className="mt-2 font-mono text-xs text-cyan-300/60">
          Last updated {LAST_UPDATED}
        </p>
        <p className="mt-4 text-sm leading-relaxed text-cyan-100/80">
          These terms govern access to the Mirror Image website, accounts,
          deck tools, playtester, and paid features. By creating an account
          or using the site you agree to them. Personal information is
          described in the{" "}
          <Link
            to={ROUTES.PRIVACY}
            className="text-cyan-200 underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          . Contact{" "}
          <a
            className="text-cyan-200 underline underline-offset-2"
            href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
          >
            {PRIVACY_CONTACT_EMAIL}
          </a>
          .
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          ELIGIBILITY
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          You must be able to form a binding contract in your jurisdiction.
          If you use the site for an organization, you confirm you may bind
          that organization.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          ACCOUNTS
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            An account is required for decks, play, and paid plans. Keep
            credentials confidential. You are responsible for activity under
            your account.
          </li>
          <li>
            Provide accurate registration details and keep your email
            reachable for security and billing notices.
          </li>
          <li>
            We may suspend or close accounts that abuse the service, break
            these terms, or create legal or security risk.
          </li>
        </ul>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          ACCEPTABLE USE
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            Do not attack, scrape, overload, or reverse engineer the site
            beyond ordinary use.
          </li>
          <li>
            Do not harvest unpublished or preview card data you are not
            entitled to, or share account access.
          </li>
          <li>
            Do not use the service for unlawful content, harassment, or
            fraud.
          </li>
          <li>
            Multiplayer / playtester features are for playing the game —
            do not disrupt other players’ sessions.
          </li>
        </ul>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          YOUR CONTENT
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          You keep ownership of deck names, descriptions, and arrangements
          you create. You grant us a non-exclusive licence to host, display,
          and operate that content as needed to run Mirror Image (including
          when you mark a deck public). You must have the rights to material
          you upload or publish.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          OUR CONTENT
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          The Mirror Image game, card text, art, trademarks, software, and
          site design remain ours or our licensors’. Your account does not
          transfer ownership of that IP. Paid or free access is a limited
          licence to use the service as offered.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          PAYMENTS
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-cyan-100/80">
          <li>
            Subscriptions and one-time print downloads are charged by
            Stripe. Plan access follows the status Stripe reports to us.
          </li>
          <li>
            Prices and entitlements may change; we will show current offers
            in-product before you pay.
          </li>
          <li>
            Taxes may apply. Refunds, if any, follow the offer terms and
            applicable law — contact us for billing issues.
          </li>
        </ul>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          EMAIL
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          Transactional email (verification, password reset, security) is
          part of the service. Optional mailing-list or update email is sent
          only after you opt in and can be stopped with unsubscribe.
          Delivery uses Resend in the United States.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          DELETE ACCOUNT
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          You can delete your account in settings. That cancels an active
          subscription we manage, removes decks you alone own, removes the
          account, and removes a mailing-list email that matches the
          account. Some records may remain briefly in backups or where law
          requires retention.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          DISCLAIMERS
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          The service is provided “as available.” Card text, balance, and
          features may change. We do not warrant uninterrupted or
          error-free operation. To the fullest extent allowed by law, we
          are not liable for indirect, incidental, or consequential loss,
          or loss of data or profits arising from use of the site. Our
          aggregate liability for claims relating to the service is limited
          to the greater of (a) amounts you paid us for the service in the
          three months before the claim or (b) CAD $50, except where law
          forbids that limit.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          CHANGES
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          We may change cards, features, pricing, or these terms. The
          “Last updated” date will change. Continued use after an update
          means you accept the revised terms, except where law requires a
          different process.
        </p>

        <h2 className="mt-8 font-buahs93 text-sm text-cyan-200">
          GOVERNING LAW
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-cyan-100/80">
          These terms are governed by the laws of British Columbia and the
          applicable laws of Canada, without regard to conflict-of-law
          rules. Courts in British Columbia have exclusive jurisdiction,
          except where mandatory consumer protections in your place of
          residence say otherwise.
        </p>

        <p className="mt-8 text-sm text-cyan-100/70">
          See also the{" "}
          <Link
            to={ROUTES.PRIVACY}
            className="text-cyan-200 underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </article>
    </section>
  )
}
