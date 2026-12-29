/**
 * The portal's own branding, used wherever Sanity → Portal settings leaves a field empty:
 * the sign-in page, the header and every email. Anything set in Studio wins over these.
 * To run a portal for other brands, change these with the brands in src/lib/brands.ts.
 *
 * Plain data with no imports, so it is safe in client components.
 */
export const BRANDING = {
  /** The brand dealers should recognize. */
  brandName: "Unknown Suppressors",
  /** Default Portal name: page titles, header, emails, authenticator apps. */
  portalName: "Unknown Suppressors Dealer Portal",
  /** Default support address: shown on the sign-in page, the footer and at the bottom of every email. */
  supportEmail: "sales@unknownsuppressors.com",
  /** Every email meant for staff: orders to approve, payment and sync problems, contact form messages. */
  staffEmail: "customerservice@unknownoutdoors.com",
  /**
   * Answers to emails sent from Admin → Messages come back into the portal, and this address is
   * told about each one. Until MAILGUN_WEBHOOK_SIGNING_KEY is set, the answers go here instead.
   * Set to "" to use staffEmail for the notices and the support email from the portal settings for the answers.
   */
  contactReplyTo: "customerservice@unknownoutdoors.com" as string,
  /** New dealer access requests. */
  accessRequestEmail: "cory@unknownoutdoors.com",
  /** Round logo (red K on white, already cut to a circle): the header and the email footer. */
  roundLogo: "/brands/unknown-suppressors-round.png",
  /** Wordmark, light on dark: the sign-in page. */
  wordmark: "/brands/unknown-suppressors.png",
  /** The same wordmark at 600px wide, sharp on high-density screens: the top of every email. */
  emailWordmark: "/brands/unknown-suppressors-email.png",
} as const;
