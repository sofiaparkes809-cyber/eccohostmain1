# Eccohost Admin Dashboard

## Email Hosting Product
- **Stack**: Mailcow (backend) + Roundcube at eccomail.com (webmail)
- **Migration tool**: imapsync — supports Gmail, Outlook, Yahoo, cPanel, Zoho, custom IMAP
- **VPS setup script**: `scripts/setup-email-server.sh` — run on fresh Ubuntu 22.04 VPS
- **Agent commands**: `agent/commands/emailHosting.js` (8 commands)
- **Server routes**: `server/emailHosting.js` — `/api/email-hosting/admin` + `/api/email-hosting/client`
- **Admin UI**: `components/admin/EmailHostingManager.tsx` (Overview/Sites/Plans/Servers tabs)
- **Client UI**: `components/client/EmailHosting.tsx` (Overview/Mailboxes/Migrate/DNS Guide/Resources)
- **Firebase paths**: `adminData/emailSites`, `adminData/emailPlans`, `adminData/emailServers`, `adminData/emailMigrations`

## Replit Setup

- **Workflow**: "Start application" runs `npm run dev` (concurrently runs Vite frontend on port 5000 and Express backend on port 3001)
- **Frontend**: Vite dev server on `0.0.0.0:5000` with `allowedHosts: true` for Replit proxy
- **Backend**: Express API server on `localhost:3001`
- **Deployment**: Autoscale — build with `npm run build`, run with `npm start` (Express serves `dist/` in production)

# Eccohost

A React-based website for a web hosting provider (Eccohost) featuring:
- Landing pages for hosting services (Shared, WordPress, VPS, Cloud, Reseller)
- AI-powered chatbot (using DeepSeek API)
- Live chat system with Firebase Realtime Database
- Contact/support forms via EmailJS
- Embeddable chat widget

## Tech Stack

- **Frontend**: React 18 + TypeScript
- **Build Tool**: Vite 5
- **Styling**: Tailwind CSS + PostCSS
- **Routing**: react-router-dom v6
- **Database**: Firebase Realtime Database (chat sessions/messages)
- **AI**: DeepSeek API (via Vite proxy at `/deepseek`)
- **Email**: Customer.io REST API (transactional emails via `server/email.js`)

## Project Structure

- `src/` — root level (App.tsx, index.tsx, embed.tsx, firebaseConfig.ts)
- `components/` — reusable UI (Chatbot.tsx, Layout.tsx, etc.)
- `pages/` — individual page components
- `context/` — React Context providers (Chat, Currency, Content, LiveChat)
- `public/` — static assets and PHP placeholder scripts
- `whmcs_module/` & `modules/` — WHMCS integration placeholders

## Cart System (Primary Ordering Flow)
- **CartContext** (`context/CartContext.tsx`) — React context with localStorage persistence (`eccohost_cart`); exports `addItem`, `removeItem`, `updateItem`, `clearCart`, `openCart`, `closeCart`, `itemCount`
- **CartItem** type (`types.ts`) — `type: 'hosting'|'domain'|'domain-transfer'`, `priceUsd`, `billingCycle`, `domain`, `eppCode`, `isFree`, etc.
- **CartDrawer** (`components/CartDrawer.tsx`) — sliding panel rendered in Layout; shows items with prices, remove buttons, subtotal, promo hint; "Proceed to Checkout" navigates to `/checkout`
- **Cart Icon** in Layout header — badge with item count, opens CartDrawer on click
- **Checkout Page** (`/checkout`, `pages/Checkout.tsx`) — standalone route (not nested under Layout); 4-step: Cart Review → Account (sign in/register, skipped for logged-in users) → Contact Details → Review & Payment; writes order + invoice + domain records to Firebase; sends confirmation + invoice emails; redirects to home if cart is empty

## Order Wizard (Configurator)
- `/order` — now a "configurator" that ends with **"Add to Cart"** instead of going to account/payment
- URL params: `?plan=PlanName&monthly=X.XX&yearly=X.XX&type=shared|wordpress|vps|cloud|reseller`
- For hosting plans: step 1 (domain selection) + step 2 (billing cycle) → "Add to Cart" → opens CartDrawer
- **AI Mode** (`?productType=ai&app=n8n&planId=<id>&plan=<name>&monthly=<price>&type=ai`): skips steps 1 & 2; starts at step 3 (account) or step 4 (review) if already logged in; service written with `serviceType:'ai'`, `app`, `planId` extra fields; no domain required
- For domain-only (`?mode=domain`): step 1 (domain search/select) → "Add to Cart" → opens CartDrawer
- Adds 1 hosting item + 1 domain/domain-transfer item (if applicable) to cart
- Firebase paths: `adminData/orders/{orderId}`, `adminData/invoices/{invoiceId}`, `adminData/domains/{domainId}`

## AI Knowledge Base System

A shared knowledge base that powers all three AI touch-points: WhatsApp bot, website chatbot (Eccofy), and client area chatbot.

### Architecture
- **Firebase paths**: `adminData/knowledgeBase/articles` (CRUD), `adminData/knowledgeBase/websiteSnapshot` (pricing snapshot)
- **Loader**: `server/knowledgeBase.js` — singleton with in-memory cache and Firebase real-time listeners; refreshes automatically when data changes in Firebase
- **Injection**: `getKnowledgeBlock()` is called at request time in both `/api/chat` (website/client chatbot) and `getAiReply()` in `server/baileys.js` (WhatsApp bot)

### Admin UI
- `components/admin/KnowledgeBaseManager.tsx` — two-tab UI:
  - **Articles**: list with category filter, Add/Edit/Delete, form with title/category/content fields
  - **Website Content**: shows pricing snapshot table (Shared, WP, VPS, Cloud, Reseller, Domains), "Sync Website Content" button
- Wired into `pages/Admin.tsx` sidebar under "Messaging" section with purple styling

### API Endpoints (admin-protected)
- `GET /api/admin/kb/articles` — list all articles
- `POST /api/admin/kb/articles` — create article
- `PUT /api/admin/kb/articles/:id` — update article
- `DELETE /api/admin/kb/articles/:id` — delete article
- `GET /api/admin/kb/snapshot` — get pricing snapshot
- `POST /api/admin/kb/sync` — sync pricing from `adminData/products` + domain TLDs from `siteContent`
- `GET /api/admin/kb/status` — cache status (article count, sync time)

### Article Schema
Each article: `{ id, title, category, content, createdAt, updatedAt }`
Categories: General, Account Management, cPanel, Billing, Technical, Domains, WordPress, Email, Security

## Admin Dashboard (WHMCS-like)

The admin dashboard at `/admin` now includes full WHMCS-like business management modules, all backed by Firebase Realtime Database under `/adminData/`:

- **Dashboard Overview** — live stats cards (clients, services, invoices, tickets, revenue, expiring domains) + recent activity feed
- **Client Management** (`/adminData/clients`) — CRUD with search, filter, status badges, and a full detail modal
- **Hosting Services** (`/adminData/services`) — manage plans with pricing, billing cycles, expiry warnings
- **Invoices & Billing** (`/adminData/invoices`) — create invoices with line items, mark paid/unpaid, view invoice detail
- **Support Tickets** (`/adminData/tickets`) — two-panel ticket system with threaded replies and admin reply feature
- **Domain Management** (`/adminData/domains`) — track domains with expiry countdowns, registrar, nameservers, auto-renew
- **Content CMS** — existing editor for website content
- **Menu Manager** — existing navigation editor
- **Live Chat** — existing real-time chat system
- **Server Management** (`/adminData/servers`) — add/edit/delete multiple hosting servers (WHM/cPanel + 20i); "Detect Servers" button auto-scans all servers and assigns each hosting service to the correct server based on cPanel username and domain matching; replaces the old single-server ServerConfig component
- **Promo Codes** (`/adminData/promoCodes`) — full CRUD for discount codes; supports percent and fixed-amount types, usage limits, expiry dates, active/inactive toggle
- **Automation** (`components/admin/CronManager.tsx`) — full cron job management panel (see Automation System section below)
- **Settings** — existing admin credentials management

Components live in `components/admin/` directory.

## Product Management (Single Source of Truth)

All pricing plans displayed on public hosting pages (Shared, Reseller, Cloud, VPS, WordPress, Home) are sourced exclusively from **Firebase `adminData/products`**, managed via the admin **Products & Services** tab.

### Product Fields
- `id`, `name`, `type` (`shared`|`reseller`|`wordpress`|`vps`|`cloud`|`dedicated`|`other`), `description`, `status` (`active`|`inactive`)
- `pricing.monthly/quarterly/semiAnnually/annually` — numeric USD amounts
- `specs.diskSpace/bandwidth/databases/emailAccounts/domains/subdomains/ftpAccounts/sslCertificate/freeDomainAnnual`
- `features` — string array displayed as bullet points on pricing cards
- `whmPackage` — WHM package name for auto-provisioning
- `autoProvision` — boolean; whether to auto-create cPanel on service activation
- `isPopular` — highlights plan with "Most Popular" badge
- `displayOnHomePage` — includes product in the Home page pricing section
- `sortOrder` — numeric sort (ascending); lower = appears first
- `buttonText` — CTA text on pricing card (default: "Get Started")
- `createdAt` — timestamp

### Page Behaviour — Public API Endpoint Pattern
All hosting pages fetch products via `GET /api/products/public?type=X` (Admin SDK, no auth required). This ensures logged-out visitors always see live pricing from the admin Products tab instead of stale CMS data. Firebase direct reads are NOT used (Firebase security rules block unauthenticated access).

- `SharedHosting` — `/api/products/public?type=shared`
- `ResellerHosting` — `/api/products/public?type=reseller`
- `CloudHosting` — `/api/products/public?type=cloud`
- `VPSHosting` — `/api/products/public?type=vps`
- `WordPressHosting` — uses `/api/wp-hosting/client/packages` first, then `/api/products/public?type=wordpress`, then CMS
- `Home` — uses `/api/products/public` (no type param) which returns `displayOnHomePage:true` shared products; falls back to `data.pricing.plans`
- `N8nHosting` (`/self-hosted-n8n`) — uses `GET /api/ai-plans/public` (new endpoint); filters plans where `app === 'n8n'` or `app` is unset; CTAs → `/order?productType=ai&app=n8n&planId=<id>&plan=<name>&monthly=<price>&type=ai`

Products are sorted by `sortOrder` ascending (then by `createdAt`), so display order is fully controlled in the admin panel.

### Admin Tools
- **Import from Website** — one-click sync from CMS `pricing.plans` into Firebase products (skips duplicates)
- **Create Product** — full form with Details (name, type, status, WHM package, display/ordering flags), Pricing, Specs, Features tabs

## Automation System (Cron Jobs)

`server/cron.js` runs 4 scheduled jobs via `node-cron`:

| Job | Schedule (UTC) | Firebase path |
|-----|---------------|---------------|
| Invoice Generator | 08:00 | Creates renewal invoices 14 days before expiry |
| Reminder Emails | 09:00 | Sends staged reminders at [14,7,3,1] days before expiry |
| Overdue Marker | 00:05 | Marks unpaid invoices overdue when due date passes |
| Auto Suspend | 10:00 | Suspends services past grace period (default: OFF) |

### Firebase paths used
- `adminData/cronConfig` — persisted configuration (`autoSuspendEnabled`, `gracePeriodDays`, `invoiceLeadDays`, `reminderDays`)
- `adminData/cronLogs` — append-only run log (jobId, timestamp, processed, skipped, actions, status)
- `adminData/cronStatus/{jobId}` — last-run summary per job
- `adminData/reminderLog/{serviceId}` — per-service cycle tracking (`invoiceGenerated`, `cycleKey`, `r14`/`r7`/`r3`/`r1`, `suspended`, `suspendedAt`)
- `adminData/invoiceCounter` — auto-incrementing invoice number sequence

### API endpoints
- `GET /api/admin/cron/config` — get current config
- `PUT /api/admin/cron/config` — update config
- `POST /api/admin/cron/run/:job` — manually trigger a job
- `GET /api/admin/cron/logs` — fetch run history + per-job status

### Key design decisions
- Auto-suspend is **OFF by default** — admin must explicitly enable it
- Accounts are **never auto-terminated** — only suspended; admin must manually cancel
- Cycle tracking via `cycleKey` (YYYY-MM from expiryDate) prevents duplicate invoices/reminders per billing cycle
- Suspension calls WHM or 20i API directly from cron.js (no HTTP round-trip to self)

## Client Area (WHMCS-like Client Portal)

The client portal at `/client-area` allows Eccohost customers to self-manage their account:

- **Login / Register** — Firebase Auth (email/password), self-registration creates a record in `/adminData/clients`
- **Dashboard** — Overview stats (active services, unpaid invoices, open tickets, domains), recent items, quick actions
- **My Services** — List of hosting plans with status, expiry warnings, expandable detail view; **"Order New Service"** panel (product picker, billing cycle selector, domain action, writes service+order+invoice to Firebase)
- **Order History** — `ClientOrders.tsx` shows all client orders with collapsible cards: cart item breakdown, linked service statuses, invoice info, and "Pay Invoice" shortcut; searchable and filterable by status
- **Invoices** — Full billing history with filter by status, printable invoice modal, outstanding balance summary
- **Support Tickets** — Submit new tickets (department, priority), two-panel threaded reply view, status filters
- **Domains** — Registered domain list with expiry countdown, auto-renew status, nameservers, DNS management; **"Register a Domain"** section (inline domain checker → availability result → order modal → writes domain+order+invoice to Firebase)
- **Profile** — Edit contact info, change password with current-password re-authentication
- **WordPress Sites** — Dedicated tab for fully managed WordPress hosting (see WordPress Hosting section)

Data linking: clients are matched by email to `adminData/clients`, then services/invoices/domains are filtered by `clientId`, and tickets by `clientEmail`. Admin-created records automatically appear for clients once they sign in with the matching email.

Components live in `components/client/` directory.

## Order Flow

- **Hosting mode** (`/order?plan=X&monthly=Y&yearly=Z&type=T`) — 4-step wizard: Domain Selection → Account Creation → Billing Cycle → Payment (bank transfer) → Confirmed; writes auth+client+invoice+order+**service (status=pending)**
- **Domain registration mode** (`/order?mode=domain&domain=X&price=Y&tld=Z`) — 3-step wizard: Domain Confirm/Search → Account Details → Payment (bank transfer) → Confirmed; writes auth+client+invoice+order+domain (status=pending)
- **Domain transfer mode** (`/order?mode=domain&action=transfer&domain=X&tld=Z`) — same 3-step flow but step 1 collects EPP/Auth code from user; domain is marked as pending transfer
- All public "Register" buttons (Home, Domains pages) link internally via `<Link>` to the domain-mode order wizard
- The Home page "Transfer" button links internally to `/order?mode=domain&action=transfer`
- TLD pricing cards on the Domains page link to `/order?mode=domain&tld=X&price=Y`
- Bank transfer payment step: reads `adminData/whmConfig/bankTransfer` and displays banking details; promo code field validates against `adminData/promoCodes/{CODE}`
- Promo codes stored at `adminData/promoCodes/{CODE}`: `{ code, type:'percent'|'fixed', value, active, maxUses?, usedCount, expiresAt?, description? }`
- `finalTotal` (after promo discount) is recorded in all Firebase order/invoice records; sidebar shows crossed-out original price + discount line when promo applied

## Firebase Rules Required

For both admin and client areas to work, `adminData` must have these rules in the Firebase console:
```json
"adminData": {
  ".read": "auth != null",
  ".write": "auth != null"
}
```

## Multi-Server Hosting Integration

A Node.js/Express backend (`server/index.js`) proxies all WHM and 20i API calls server-side, keeping credentials out of the browser. Supports multiple WHM servers (e.g. spg1, spg20) and 20i reseller accounts simultaneously.

**Server Storage:** Servers stored at `adminData/servers/{id}` with `{ id, name, type:'whm'|'20i', host, token, defaultPackage, defaultNameservers }`. Tokens never sent to browser.

**Service Type Routing:** Each `HostingService` has `serviceType?: 'shared'|'wordpress'|'reseller'|'vps'|'20i'` and `serverId?` which routes actions and login to the correct server:
- `shared` / `wordpress` → cPanel autologin on assigned WHM server
- `reseller` → WHM autologin (`target=whm`) on assigned WHM server
- `20i` → StackCP SSO via 20i auth flow
- `vps` → No panel login (contact support)

**20i SSO Flow:**
1. POST `auth-api.20i.com:3000/login/authenticate` (Bearer apiKey, grant_type=client_credentials, scope=stack-user:packageId) → access_token
2. POST `stackcp.com/login/implicitBranded` (access_token + brandCustomisations) → session_id
3. Redirect to `stackcp.com/login/sso?PHPSESSID=session_id`

**Detect Servers (`POST /api/whm/detect-servers`):**
- Queries all WHM servers for listaccts, builds username→server map
- Queries all 20i servers for package list, builds domain→packageId map
- Scans all `adminData/services`, matches by cpanelUsername then domain
- Writes `serverId`, `serviceType`, `cpanelServer`, `twentyiPackageId` to matched services
- Returns count of updated vs unmatched services

**API Endpoints:**
- `GET /api/servers` — list servers (tokens hidden)
- `POST /api/servers` — add/update server
- `DELETE /api/servers/:id` — delete server
- `GET /api/whm/autologin?username=X&server=serverId&target=cpanel|whm` — multi-server aware cPanel/WHM session
- `GET /api/20i/autologin?server=serverId&packageId=X` — StackCP SSO URL
- `POST /api/whm/detect-servers` — auto-assign services to servers
- `POST /api/whm/suspend` / `unsuspend` / `terminate` — pass `serverId` in body for routing
- `POST /api/20i/suspend` / `unsuspend` — correct body: `{"includeRepeated":true,"subservices":{"default":false/true}}` per 20i API docs
- `POST /api/20i/changepackage` — uses `POST /reseller/*/updatePackage` with `{id:[pkgId], packageBundleTypes:{pkgId:newType}}`
- `GET /api/whm/accounts?server=serverId` — list cPanel accounts on specific server
- `POST /api/whm/provision` — create cPanel account

**Security:** All server tokens stored in Firebase `adminData/servers` under admin authentication. Auto-login uses server-side credentials only — browser never sees tokens. All admin endpoints require `X-Admin-Secret` header.

**WordPress Admin Auto-Login (`POST /api/whm/wp-autologin`):**
- Called when a client clicks "Admin Login" on a WordPress hosting service
- WP credentials stored at `adminData/services/{id}/wpAdminUsername` and `wpAdminPassword`
- Confirmed working method: **cPanel UAPI `Fileman/save_file_content` with cpsess + Cookie auth**
  1. WHM `create_user_session` creates a one-time session URL for the cPanel user
  2. Server follows the redirect chain collecting `Set-Cookie` headers (`cpsession`, `cprelogin`) and the final `cpsess` token from the redirect path
  3. Server POSTs raw PHP auto-login script to `/{cpsess}/execute/Fileman/save_file_content` with `Cookie` header — both cpsess AND cookies are required; cpsess-only returns HTML, cookie-only returns 401
  4. The PHP file writes itself to `public_html/_ecco_{TOKEN}.php`, runs `wp_set_auth_cookie()`, then self-deletes and redirects to `wp-admin`
  5. Server returns the PHP file URL to the browser; browser visits it and lands in WordPress dashboard
- **Critical notes for this cPanel server (spg1.cloudpowerdns.com)**:
  - `save_file_content` writes the `content` param **literally** — do NOT base64-encode, send raw PHP
  - Softaculous UAPI module not installed (`Can't locate Cpanel/API/Softaculous.pm`) — all Softaculous paths fail fast
  - Plugin auto-login IP (34.47.206.121) is CAPTCHA-blocked by WAF — browser-side plugin call is skipped
  - Session Softaculous web interface always returns 401 — removed entirely
  - WHM proxy file upload returns 500 "No data returned" — kept as fallback but not primary

## Development

- Dev server: Vite on port 5000, Express API on port 3001
- Vite proxies `/api` to Express, `/deepseek` to DeepSeek API
- `npm run dev` — starts both Express API server (port 3001) and Vite (port 5000)
- `npm run server` — start Express API server only
- `npm run build` — build Vite frontend to `dist/`

## Deployment

- Configured as **autoscale** Node.js deployment
- Build: `npm run build` (Vite)
- Run: `node server/index.js` (Express serves built app + API on port 5000)
- The Express server serves `dist/` as static files in production

## WordPress Hosting (Fully Managed)

A complete managed WordPress hosting product built on OpenLiteSpeed + LiteSpeed Cache + Redis + WP-CLI.

### Architecture
- **Replit never SSH's to VPS directly.** Instead, Replit writes job records to Firebase at `adminData/agentJobs/{jobId}` with `status: 'pending'`.
- **VPS Agent** (`agent/index.js` + `agent/commands/`) polls Firebase via `onValue`, executes jobs, and writes results back to Firebase.
- **`waitForJob()`** in `server/wpHosting.js` polls Firebase until the job completes or times out (90s).

### Key Files
| File | Purpose |
|------|---------|
| `server/wpHosting.js` | All backend API routes (admin + client) |
| `server/wpCrypto.js` | AES-256-GCM credential encryption |
| `server/wpHostingEmails.js` | 9 transactional email templates |
| `agent/index.js` | VPS agent — Firebase listener + job dispatcher |
| `agent/commands/*.js` | Per-operation handlers (createSite, backups, staging, etc.) |
| `scripts/setup-server.sh` | One-command Ubuntu 22.04 VPS setup script |
| `server/wpBootstrap.js` | Bootstrap system — token generation, script delivery, progress ingestion |
| `components/admin/WpHostingManager.tsx` | Admin UI (4 tabs: Overview, Sites, Packages, Servers) |
| `components/client/WpHosting.tsx` | Client site cards + Add site form |
| `components/client/WpSiteDetail.tsx` | Per-site detail (Overview, Files, DB, Backups, Staging, Subdomains, Settings) |
| `components/client/WpFileManager.tsx` | Two-panel file manager with inline code editor |

### Malware Scanning & Security
- **Agent command**: `scan-malware` — scans all `.php/.js/.html` files in a site's `public_html/` using 18 built-in regex patterns (eval/base64, webshells, shell injections, etc.) plus optional maldet if installed
- **Agent commands**: `quarantine-site` / `unquarantine-site` — disables/re-enables the OLS vhost and creates a `.quarantined` marker
- **Admin routes**: `POST /sites/:id/scan`, `GET /malware-alerts`, `POST /malware-alerts/:id/resolve`, `POST /sites/:id/quarantine`, `POST /sites/:id/unquarantine`
- **Cron**: daily scan at 03:00 UTC scans all `active` sites; infected sites create alerts at `adminData/malwareAlerts/{alertId}`
- **Admin UI**: red alert banner in Overview tab (view infected files, quarantine, resolve); Scan button per site in Sites tab (shows Clean/N threats/Scanning status); tab label shows open alert count
- **Email**: admin alert email sent on malware detection (via `adminData/settings/adminEmail` or `ADMIN_EMAIL` env var)
- **Firebase paths**: `adminData/malwareAlerts/{alertId}`, `adminData/wpSites/{id}.lastScanStatus/lastScanAt/lastScanCount`

### Bootstrap System
The "Servers" tab in admin lets you add a VPS and self-configure it automatically:
1. Admin adds server (name, IP, optional B2 credentials)
2. Admin clicks **Generate Bootstrap Command** → single-use token created at `adminData/wpBootstrapTokens/{token}` (24h TTL)
3. Admin copies `sudo bash <(curl -fsSL {API}/api/wp-hosting/bootstrap/{token})` and runs it on a fresh Ubuntu 22.04 VPS
4. Bootstrap script: fetches Firebase SA JSON + agent files from Replit API → runs non-interactive `setup-server.sh` → starts agent via PM2
5. Agent reports progress back to `/api/wp-hosting/bootstrap/{token}/progress`; admin UI polls `GET /api/wp-hosting/admin/servers/{id}/bootstrap-status` and shows live log + step tracker

### Firebase Paths
- `adminData/wpSites/{siteId}` — site records
- `adminData/wpPackages/{pkgId}` — hosting packages
- `adminData/wpServers/{serverId}` — server records (bootstrapStatus, bootstrapLog, agentStatus, lastSeen)
- `adminData/wpBootstrapTokens/{token}` — single-use bootstrap tokens (24h TTL)
- `adminData/agentJobs/{jobId}` — job queue (pending → running → completed/failed)

### Site Directory Structure on VPS
```
/home/{linuxUser}/sites/{domain}/public_html/
/home/{linuxUser}/sites/{domain}/logs/
/home/{linuxUser}/sites/{domain}/tmp/
/home/{linuxUser}/backups/
```

### Client Routes
All client-facing routes require Firebase JWT: `Authorization: Bearer {idToken}`
- `GET /api/wp-hosting/client/sites` — list own sites
- `POST /api/wp-hosting/client/sites` — order new site
- `GET /api/wp-hosting/client/sites/:id/credentials` — get SFTP/DB credentials (decrypted)
- `POST /api/wp-hosting/client/sites/:id/files/*` — file manager operations
- `POST /api/wp-hosting/client/sites/:id/backup` / `restore` — backup management
- `POST /api/wp-hosting/client/sites/:id/staging/create` / `push` — staging
- `POST /api/wp-hosting/client/sites/:id/change-php` — PHP version
- `POST /api/wp-hosting/client/sites/:id/reset-wp-password` — WP admin password
- `DELETE /api/wp-hosting/client/sites/:id` — delete site (requires domain confirmation)
- `GET /api/wp-hosting/client/sites/:id/subdomains` — list subdomains
- `POST /api/wp-hosting/client/sites/:id/subdomains` — create subdomain (dispatches `create-subdomain` agent job)
- `DELETE /api/wp-hosting/client/sites/:id/subdomains/:subId` — delete subdomain + files
- `POST /api/wp-hosting/client/sites/:id/subdomains/:subId/install-wp` — install WordPress on subdomain
- `GET /api/wp-hosting/client/packages` — **public** list of visible packages (no auth required)

### WP Hosting Package Fields
Packages stored at `adminData/wpHostingPackages` now include:
- `sites` — max WordPress sites
- `diskGB` — storage per site in GB (total = sites × diskGB)
- `databases` — max databases (5 per site)
- `phpWorkers` — max concurrent PHP workers
- `phpMemoryMB` — PHP memory_limit in MB
- `phpMaxExecSec` — max_execution_time in seconds
- `uploadSizeMB` — upload_max_filesize in MB
- `staging`, `cdn`, `redis`, `prioritySupport` — boolean feature flags
- `priceMonthly`, `priceYearly` — prices in store currency

### Subdomain Manager (Client Area)
- New "Subdomains" tab in `WpSiteDetail.tsx`
- Create subdomain → OLS vhost + SSL + document root created via agent
- Install WordPress on any subdomain via WP-CLI
- Delete subdomain → removes vhost + files
- WP Admin credentials shown after WordPress install
- Firebase path: `adminData/wpSites/{siteId}/subdomains/{subId}`

### Agent Commands (new)
- `create-subdomain` — creates OLS vhost + docroot + attempts Let's Encrypt SSL
- `delete-subdomain` — removes OLS vhost + docroot
- `install-wp-subdomain` — WP-CLI full install on subdomain docroot + LiteSpeed Cache plugin

### Environment Variables
- `WP_CRED_ENCRYPTION_KEY` — 64 hex chars, AES-256-GCM key for encrypting VPS credentials in Firebase

## Password Reset & Account Activation Flow

### Regular clients (have Firebase account)
1. User submits email on `/client-area` forgot-password form → `POST /api/email/forgot-password`
2. Server calls `adminAuth.generatePasswordResetLink(email)`, extracts the `oobCode` from Firebase's generated URL
3. A branded email is sent with a link pointing to our custom page: `${APP_URL}/reset-password?oobCode=XXX&apiKey=XXX`
4. User lands on `pages/ResetPassword.tsx`, enters new password → `confirmPasswordReset(auth, oobCode, newPassword)`
5. On success, redirected to `/client-area`

### WHMCS imported clients (no Firebase account yet)
1. Same flow — user submits email on forgot-password form
2. `generatePasswordResetLink` fails with `auth/user-not-found` (no Firebase Auth account)
3. Server scans `adminData/clients` + legacy `clients` ref to detect imported client by email
4. A 24-hour `preRegToken` is stored in `adminData/preRegVerified/` and an activation email is sent
5. Activation link: `${APP_URL}/reset-password?setup=1&preRegToken=XXX&email=XXX`
6. User lands on `pages/ResetPassword.tsx` in setup mode → enters password → `createUserWithEmailAndPassword` creates Firebase account
7. `POST /api/client/complete-registration` with `preRegToken` links WHMCS data (email scan matches existing record) and marks email verified
8. On success, redirected to `/client-area`

### Firebase action code redirect
`pages/VerifyEmail.tsx` handles Firebase's default action URL redirects. If `mode=resetPassword` is in the URL, it extracts `oobCode` and redirects to `/reset-password` (our custom page) so Firebase's own pages are never shown.

### Key files
- `pages/ResetPassword.tsx` — branded reset/activation page
- `server/email.js` — `sendPasswordResetEmail()` and `sendAccountSetupEmail()` templates
- `server/index.js` — `POST /api/email/forgot-password` endpoint

## Environment Variables

- `API_KEY` — DeepSeek API key (optional, for AI chatbot)
- `WHM_HOST` — WHM server hostname (optional, can also be set via admin UI)
- `WHM_TOKEN` — WHM API token (optional, can also be set via admin UI)
- `WP_CRED_ENCRYPTION_KEY` — 64 hex chars for AES-256-GCM credential encryption (WP Hosting)
- `APP_URL` — canonical public URL (e.g. `https://eccohost.com`) used in email links; falls back to `REPLIT_DOMAINS`
- Firebase config is in `firebaseConfig.ts`
