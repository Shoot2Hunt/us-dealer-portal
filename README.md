# Dealer Portal

An invite-only dealer portal for **Unknown Suppressors**. Dealers see live inventory from the Unknown Suppressors
WooCommerce store, check out, and pay by card, ACH, check or invoice. Each order becomes a WooCommerce order to fulfill.

**One codebase, more portals.** The brands a portal sells are listed in one place, `src/lib/brands.ts`. The code still
supports several brands per portal (one WooCommerce store and one Authorize.net account each, with per-brand checkout),
which the Salmon River Solutions portal (Salmon River Solutions, Unknown Munitions and Shoot2Hunt) will use. To set up
that portal from a copy of this repo: change the list in `src/lib/brands.ts`, give it its own database, Vercel project and
env vars (`WOO_<PREFIX>_*`, `AUTHNET_<PREFIX>_*`), and add its Brands in Studio. Brand filters and pickers only appear when
a portal has more than one brand, and Sanity Brand documents for brands not in the list are ignored.

**Stack:** Next.js 16 (App Router) · React 19 · Sanity Studio (embedded at `/studio`) · Postgres (Neon) with Drizzle · Authorize.net · WooCommerce REST API · Vercel.

## Where things live

| What | Where | Edited by |
| --- | --- | --- |
| Portal name, logo, sign-in text, support contact | Sanity → Portal settings | Admins in `/studio` |
| Brands: name, logo, colors, website | Sanity → Brands | Admins |
| Announcements, pages (terms, FAQ…), theme, header, footer | Sanity | Admins |
| Payment, security and site settings (analytics, cookie banner, maintenance mode) | Postgres, edited in Studio → Settings | Admins and super admins |
| Brand rules: dealer discount %, SOT-required categories, shipping restrictions by state | Postgres, edited in Studio → Catalog → Brand rules | Admins |
| Per-product dealer price, minimum qty, hide, featured, dealer note | Postgres, edited in Studio → Catalog → Products | Admins |
| Promotions, discount codes, contact messages (Inbox) | Postgres, edited in Studio | Admins |
| Access requests, dealers, FFL/SOT verification, order approvals, orders, check payments, sync health | Postgres, managed at `/admin` | Admins |
| Which products are shown to dealers | Postgres, ticked at `/admin/products` | Admins |
| Products, stock, retail price | WooCommerce (mirrored into Postgres) | Each store |

**Private data stays out of Sanity.** On Sanity's free plan a dataset is public: anyone with the project ID can read it. So
only content that is fine to be public lives there. Prices, codes, rules, settings and messages are in Postgres;
Studio edits them through the portal's own API (`/api/admin/data`: admins with `content.edit`; payment, security and site settings need `settings.manage`, which only admins and super admins have), using forms
defined once in `src/lib/admin-data/defs.ts`. Those changes show in the portal on the next page load.

Sanity content shows in the portal within 30 seconds (instantly if you add the optional Sanity webhook).

## How it works

- **Access:** every page requires sign-in (`src/proxy.ts`). New dealers sign up at `/request-access` with their FFL and SOT. They get a set-password link straight away and can order before anyone has checked their licenses: their account is **pending** (a dealer with no approver on record, `isPendingDealer`), they see standard dealer prices, and their orders wait in **/admin/approvals**, which shows their FFL/SOT copies. Approving their first order, or their request at `/admin/requests`, approves the account; denying the request closes it and rejects the held orders (`src/lib/dealer-accounts.ts`). Approving by hand is then only needed for existing dealers and their pricing.
- **Inventory:** WooCommerce webhooks plus a tiny WordPress plugin (`wordpress/dealer-portal-stock-ping.php`) push stock changes to `/api/webhooks/woo/<store>`. The portal re-reads the product from the store and updates Postgres. A cron re-syncs changed products every 15 minutes and does a full sync nightly. The inventory page polls every 10 seconds.
- **Which products dealers see:** sync imports every published product, but dealers only see the ones ticked at **/admin/products** (`product_listings`, one row per product with all its variations). Products a sync brings in later (`inventory.created_at`) wait under **New**, newest first, until someone decides; products already there when picking started have no status. Products marked **Not for dealers** stay hidden however often they sync. The rule is applied in `toCatalogItem` (`src/lib/catalog.ts`), so it covers inventory, product pages, the cart and checkout. Studio's Product settings → Hidden still works on top of this.
- **Payments, per brand:** each brand has its own Authorize.net account (`AUTHNET_<PREFIX>_API_LOGIN_ID`, `_TRANSACTION_KEY`, `_CLIENT_KEY`; see `src/lib/authnet.ts` and **/admin/payments**), so its share of an order is charged straight to that company. At checkout the dealer picks a method for each brand in the cart. Brands with an account take card (and ACH once it's on in Studio); brands without one take mailed checks and invoicing. The same card is tokenized once per brand by Accept.js, because a token only works with one account. A card fee (Studio → Payment settings → Card fee %, 3.5% to start) is added on top of card payments, shown before paying, recorded in `payments.fee` and added to the brand's WooCommerce order as a fee line. Each brand's WooCommerce order is released as soon as that brand is paid.
- **Checkout:** stock is re-checked live against each store, prices come from Sanity (dealer price or brand discount), and SOT and state shipping rules are enforced. Cards are only **authorized** (funds held, not charged), then eChecks are debited (eCheck has no authorize-only step). Any decline voids everything already done in every brand's account, so the dealer is never charged for a failed order.
- **Order approvals:** every new order comes in as **Pending approval** and waits at **/admin/approvals** (admins and super admins; the admin bar, sidebar and the staff email to customerservice@unknownoutdoors.com show new ones). Each brand's WooCommerce order is created with the **Dealer Order** status (from the store's own plugin; the portal finds it by that name, and falls back to On hold if the store has none). Stock is reserved only if that plugin reduces stock for the status as On hold does. **Approve** captures the card authorizations and releases the order as below. If a capture fails, the order stays pending and you can approve again. **Reject** voids the authorizations and any eCheck, cancels the WooCommerce orders (stock goes back) and emails the dealer the reason. Card authorizations expire after about 30 days, and the page warns 5 days ahead. Invoice amounts on pending orders count toward the dealer's credit limit but don't show on their Billing page until approved. Code: `src/lib/approve-order.ts`.
- **Orders:** one WooCommerce order per brand, with dealer prices as explicit line totals. Once approved: paid in full by card → **Processing**. Waiting on a check or ACH → stays a **Dealer Order**, released automatically when the eCheck settles (hourly cron) or when an admin marks the check received. Returned eChecks put the order back on hold and email the admin. WooCommerce status and tracking numbers flow back to the dealer's order page, and so do staff edits to an order's items, quantities, prices, shipping address and PO (`src/lib/woo/order-sync.ts`): before approval a card authorization shrinks to the new total, a check or invoice still owed changes to match, a larger total becomes a balance due on the dealer's Billing page, and money already taken beyond the new total is emailed to the admins to refund.
- **Email:** sent through Resend (`RESEND_API_KEY`, `EMAIL_FROM`; verify the sending domain in Resend). Templates live in `src/lib/email-templates.ts` and pick up the portal name, logo and support contact from Sanity. Emails: access request (to cory@unknownoutdoors.com, and an optional copy to the dealer); every staff alert (orders to approve, payment and sync problems, contact form) goes to customerservice@unknownoutdoors.com. Both addresses are set in `src/lib/branding.ts`, approval welcome with set-password link, "account ready" after the first password, denial, forgot password (1-hour link at `/forgot-password`), password-changed notice, admin invites and order notices. Every send is retried up to 3 times and logged; super admins see failures at **/admin/emails** and can retry them.
- **Replies to contact messages:** admins answer from `/admin/messages/<id>`, and with Mailgun the person's email reply comes back to the same page. Setup: `MAILGUN_WEBHOOK_SIGNING_KEY`, Mailgun's MX records on `MAILGUN_DOMAIN`, and a Mailgun route with the filter `match_recipient("^reply\+.*@<MAILGUN_DOMAIN>$")` and the action `store(notify="https://<portal>/api/webhooks/mailgun")`. Without the key, answers go to `contactReplyTo` in `src/lib/branding.ts`.
- **Roles:** like WordPress roles, defined in one place, `src/lib/auth/roles.ts`. **Super admin** can do everything. **Admin** works across all brands: access requests, dealers, orders, payments, store sync and Studio content. **Brand admin** sees only one brand's requests, dealers and orders, plus Studio content. Super admins add and change admins at **/admin/dealers → Admins**, where a table shows what each role can do. Studio has its own sign-in: set `SANITY_MANAGE_TOKEN` (sanity.io/manage → API → Tokens, Administrator role) so new admins are invited to Studio as `editor` automatically, and removed admins lose access. Without it, invite them at sanity.io/manage → Members.
- **Errors:** unexpected errors show a friendly page or form message with a reference code that matches the entry in the server logs (Vercel → Logs).
- **Card and bank details** are tokenized in the browser by Authorize.net Accept.js and never touch the portal's server.

## Setup

### 1. Install and configure

```bash
npm install
cp .env.example .env.local   # fill it in as you go
```

### 2. Database (Neon Postgres)

Create a Neon project (or add Neon from the Vercel Marketplace), put the connection string in `DATABASE_URL`, then:

```bash
npm run db:push                                   # create the tables
npm run create-admin -- you@example.com "Your Name"   # prints a set-password link
```

### 3. Sanity

1. Create a project at sanity.io/manage and put its ID in `NEXT_PUBLIC_SANITY_PROJECT_ID`.
2. Under **API → CORS origins**, add `http://localhost:3000` and your production URL, with credentials allowed.
3. Invite each admin as a member of the Sanity project so they can sign in to `/studio`.
4. In `/studio`, create a **Brand** for each store in `src/lib/brands.ts`, choosing the matching **Store key**, then fill in **Portal settings**, **Payment settings** and each brand's **Brand rules**. (Studio's Postgres-backed screens need you signed in to the portal as an admin in the same browser.)
5. Optional: under **API → Webhooks**, add a webhook to `https://<your-domain>/api/revalidate` with a secret, and set `SANITY_REVALIDATE_SECRET` to the same value.

### 4. WooCommerce (on each store in `src/lib/brands.ts`)

1. **WooCommerce → Settings → Advanced → REST API:** create a **Read/Write** key for a dedicated user (for example `portal-bot`, Shop Manager role). Put it in `WOO_<STORE>_KEY` / `_SECRET` along with the store's `_URL`.
2. **WooCommerce → Settings → Advanced → Webhooks:** add webhooks for `Product created`, `Product updated`, `Product deleted`, `Order created` and `Order updated`. Point each at `https://<your-domain>/api/webhooks/woo/<store-key>` and use the same secret for all of them; put that secret in `WOO_<STORE>_WEBHOOK_SECRET`.
   Store key: `unknown-suppressors`.
3. Copy `wordpress/dealer-portal-stock-ping.php` into `wp-content/mu-plugins/` and add `DEALER_PORTAL_URL` and `DEALER_PORTAL_SECRET` to `wp-config.php` (see the top of the file). Also add `wordpress/dealer-portal-customer-role.php` as a PHP snippet in the Code Snippets plugin (Snippets → Add New, run everywhere, activate): it gives dealers on Net terms the store's **Net 30 Dealer** role (the portal sets a customer meta flag; WooCommerce's REST API can't set roles itself).
4. Run the first full import from **/admin → Store sync → Run full sync now**.

### 5. Authorize.net

Do this once **per brand**, in that brand's own Authorize.net account.

1. Create a free sandbox account at developer.authorize.net for development (one per brand).
2. **Account → Settings → API Credentials & Keys:** copy the API Login ID and a Transaction Key into `AUTHNET_<PREFIX>_API_LOGIN_ID` and `AUTHNET_<PREFIX>_TRANSACTION_KEY` (e.g. `AUTHNET_UNKNOWN_SUPPRESSORS_…`).
3. **Account → Settings → Security Settings → Manage Public Client Key:** create the client key Accept.js uses, into `AUTHNET_<PREFIX>_CLIENT_KEY`. **/admin/payments** then checks each brand's connection.
4. Make sure **eCheck.Net** is enabled on the production account, and check its transaction limits.
5. Set `AUTHNET_ENV=production` only when you go live.

### 6. Run and deploy

```bash
npm run dev     # http://localhost:3000
```

Deploy to Vercel and add the same environment variables. `vercel.json` schedules three crons: sync every 15 minutes, a full sync nightly, and ACH settlement checks hourly. Vercel's Hobby plan only runs crons once a day, so use Pro. Set `CRON_SECRET` so only Vercel can call them.

## Project map

```
src/proxy.ts                         sign-in gate for every route
src/app/(site)/(auth)/               login, request access, set password
src/app/(site)/(portal)/inventory    live inventory (polls /api/inventory)
src/app/(site)/(portal)/checkout     single or split payment, Accept.js
src/app/(site)/(portal)/orders       dealer order history and status
src/app/(site)/(portal)/admin        access requests, dealers, orders, sync health
src/app/studio/                      embedded Sanity Studio
src/app/api/webhooks/woo/[store]     WooCommerce + mu-plugin webhooks
src/app/api/cron/*                   sync, full sync, ACH settlement
src/lib/orders.ts                    checkout: pricing, rules, payments, Woo orders
src/lib/authnet.ts                   Authorize.net API client
src/lib/woo/*                        WooCommerce client, sync, orders
src/lib/catalog.ts                   dealer pricing, visibility and restrictions
src/sanity/                          schemas and content queries
wordpress/                           mu-plugin for each store
```

## Still to decide

- **Shipping:** dealers are never taxed (their WooCommerce orders are marked tax-exempt with `is_vat_exempt`), and orders are created without shipping charges. Decide whether shipping is a flat dealer rate, free over a threshold, or added by each brand. It can be made an admin setting in Sanity.
- **Card fee compliance:** card networks cap surcharges (Visa at 3%), don't allow them on debit or prepaid cards, and need notice about 30 days ahead; some states restrict them. Confirm the 3.5% fee with each brand's merchant provider.
- **Compliance:** have your compliance lead confirm the SOT and state shipping rules you enter in Sanity.
- **Truly instant updates:** polling every 10 seconds is usually enough. If you need instant push, add Pusher or Supabase Realtime and publish from `refreshProduct` in `src/lib/woo/sync.ts`.
