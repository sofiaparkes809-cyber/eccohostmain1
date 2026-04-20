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

## Order Flow (WHMCS-like)
- `/order` — 4-step wizard: Domain Selection → Account Creation → Review & Checkout → Order Confirmed
- URL params: `?plan=PlanName&monthly=X.XX&yearly=X.XX&type=shared|wordpress|vps|cloud|reseller`
- Creates Firebase Auth account, client record, order record, and invoice on completion
- All plan "Get Started" buttons on all hosting pages now link to the order wizard
- Firebase paths: `adminData/orders/{orderId}`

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
- **WHM / cPanel** (`/adminData/whmConfig`) — configure WHM server, test connection, load packages, view all cPanel accounts; **Bank Transfer** sub-tab stores bank details shown to customers during checkout
- **Promo Codes** (`/adminData/promoCodes`) — full CRUD for discount codes; supports percent and fixed-amount types, usage limits, expiry dates, active/inactive toggle
- **Settings** — existing admin credentials management

Components live in `components/admin/` directory.

## Client Area (WHMCS-like Client Portal)

The client portal at `/client-area` allows Eccohost customers to self-manage their account:

- **Login / Register** — Firebase Auth (email/password), self-registration creates a record in `/adminData/clients`
- **Dashboard** — Overview stats (active services, unpaid invoices, open tickets, domains), recent items, quick actions
- **My Services** — List of hosting plans with status, expiry warnings, expandable detail view; **"Order New Service"** panel (product picker, billing cycle selector, domain action, writes service+order+invoice to Firebase)
- **Invoices** — Full billing history with filter by status, printable invoice modal, outstanding balance summary
- **Support Tickets** — Submit new tickets (department, priority), two-panel threaded reply view, status filters
- **Domains** — Registered domain list with expiry countdown, auto-renew status, nameservers, DNS management; **"Register a Domain"** section (inline domain checker → availability result → order modal → writes domain+order+invoice to Firebase)
- **Profile** — Edit contact info, change password with current-password re-authentication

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

## WHM / cPanel Integration

A Node.js/Express backend (`server/index.js`) proxies all WHM API calls server-side, keeping credentials out of the browser.

**How it works:**
1. Admin goes to **WHM / cPanel** tab → enters WHM hostname + API token → clicks Save
2. Config is saved to Firebase (`adminData/whmConfig`) AND to `server/whm-config.json` (server-side)
3. In **Hosting Services**, each pending service shows a **Provision** button — clicking it calls WHM `createacct` API to create a cPanel account and stores the username in the service record
4. In the **Client Area → My Services**, provisioned services show a **Login to cPanel** button that calls `/api/whm/autologin` — the server generates a one-time session URL so the client never needs credentials

**WHM API endpoints (all at `/api/whm/`):**
- `GET /test` — test WHM connection
- `GET /packages` — list available packages
- `GET /accounts` — list all cPanel accounts
- `POST /provision` — create cPanel account
- `GET /autologin?username=X` — generate one-time cPanel login URL (uses server-side config only)
- `POST /suspend` / `POST /unsuspend` / `POST /terminate` — account management
- `POST /config` — save WHM config to server-side file

**Security:** The WHM API token is stored server-side in `server/whm-config.json` and environment variables. The auto-login endpoint uses only server-side credentials — the client browser never sees the WHM token.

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

## Environment Variables

- `API_KEY` — DeepSeek API key (optional, for AI chatbot)
- `WHM_HOST` — WHM server hostname (optional, can also be set via admin UI)
- `WHM_TOKEN` — WHM API token (optional, can also be set via admin UI)
- Firebase config is in `firebaseConfig.ts`
