# EccoHost Admin Dashboard — Complete Reference

## Table of Contents

1. [Getting In — Login & Authentication](#1-getting-in--login--authentication)
2. [Dashboard Layout](#2-dashboard-layout)
3. [Overview](#3-overview)
4. [Reports](#4-reports)
5. [Orders](#5-orders)
6. [Clients](#6-clients)
7. [Services](#7-services)
8. [Invoices](#8-invoices)
9. [Support Tickets](#9-support-tickets)
10. [Domains](#10-domains)
11. [Cancellations](#11-cancellations)
12. [Upgrades](#12-upgrades)
13. [Products](#13-products)
14. [Promo Codes](#14-promo-codes)
15. [Server Manager](#15-server-manager)
16. [Server Config](#16-server-config)
17. [Email Marketer](#17-email-marketer)
18. [Payments](#18-payments)
19. [WordPress Hosting](#19-wordpress-hosting)
20. [Automation (Cron Jobs)](#20-automation-cron-jobs)
21. [WHMCS Import](#21-whmcs-import)
22. [Content Editor](#22-content-editor)
23. [Menu Manager](#23-menu-manager)
24. [Live Chat](#24-live-chat)
25. [Settings](#25-settings)

---

## 1. Getting In — Login & Authentication

The admin panel lives at `/admin`. It is protected by **Firebase Authentication** — no one can see any tab without being signed in.

**Login flow:**
1. Navigate to `/admin`
2. Enter your admin email and password
3. On success, Firebase creates a session and the full dashboard loads
4. On failure, the form shows "Invalid Email or Password"

**Session persistence:** Your login persists across browser refreshes using Firebase's built-in session storage. Click **Logout** (bottom of the sidebar) to end the session.

**Changing credentials:** Go to **Settings → Admin Account** to update your email or password at any time.

**Admin Secret Key:** Certain backend operations (e.g. VPS provisioning via SolusVM, impersonating a client) require the `VITE_ADMIN_SECRET` environment variable to be set on the server. This is configured once in the environment and never shown in the UI.

---

## 2. Dashboard Layout

The admin dashboard is a **sidebar + main content** layout.

- **Left sidebar** — vertical navigation with icons and labels for all 22 tabs. On smaller screens it collapses to icons only.
- **Main area** — swaps in the relevant management component when you click a tab.
- **Top bar** — shows the current tab name and a logout button.

All data comes from **Firebase Realtime Database** under the `adminData/` path and updates live without needing a page refresh.

---

## 3. Overview

**Tab:** Overview

The first screen you see after logging in. It gives you a real-time snapshot of the entire platform.

### Stats Cards (6 KPIs)
| Card | What it shows |
|---|---|
| Total Clients | Number of registered client accounts |
| Active Services | Hosting/VPS services with status = active |
| Open Tickets | Support tickets not yet closed |
| Unpaid Invoices | Invoices with status = unpaid |
| Total Revenue | Sum of all paid invoice amounts (USD) |
| Domains Expiring | Domains nearing their expiry date |

### Recent Activity Feed
Aggregates the latest events from 4 sources — New Clients, Invoices, Tickets, and Services — and shows up to 12 items sorted by time with relative timestamps ("5m ago", "2h ago", etc.).

### Stats Freshness
A status bar shows when the stats were last computed:
- **Green** — updated within the last 6 minutes (auto-refresh runs every 5 minutes)
- **Amber** — stats are older than 6 minutes

Click **Sync Now** to force an immediate recalculation.

---

## 4. Reports

**Tab:** Reports

A business analytics screen covering revenue, invoices, orders, and client growth.

### Time Period Selector
Choose from: This Month, Last Month, Last 3 Months, This Year, Last Year, All Time, or a specific Month/Year.

### Summary Cards
- Revenue (paid invoices in period)
- Paid / Unpaid / Overdue / Cancelled invoice counts
- Orders placed
- New clients joined

### Charts
- **Monthly Revenue Bar Chart** — horizontal bars showing paid revenue broken down by month
- **Invoice Breakdown** — percentage/count progress bars for each invoice status
- **Order Breakdown** — same breakdown for order statuses

### Data Tables
- Recent Invoices (number, client, date, status, amount)
- Recent Orders (plan, status)
- New Clients (name, date)

### CSV Export
Download reports for: Invoices, Orders, Clients, Revenue, or a Full Report (all combined).

---

## 5. Orders

**Tab:** Orders

Manages the full order lifecycle from the moment a client submits a purchase to the moment their service is live.

### Order List
- Shows the 200 most recent orders by default
- Search by domain, client name, or plan
- Filter by status: Pending, Approved, Provisioned, Cancelled

### Order Statuses
| Status | Meaning |
|---|---|
| Pending | Client placed the order, awaiting admin action |
| Approved | Admin approved it; service record created |
| Provisioned | Hosting account created on the server |
| Cancelled | Order stopped at any stage |

### Approving an Order
1. Click **Approve** on a pending order
2. A modal appears — select the target server and whether to auto-provision
3. On confirm:
   - Order status → `approved`
   - A service record is created/updated in the database
   - If a domain was ordered, a domain record is created
   - For WordPress hosting, status goes directly to `active` and an activation email is sent
   - For VPS, status goes to `active` immediately

### Cancelling an Order
Click the **X** icon on any pending or approved order. Status becomes `cancelled`.

### Manual Order Creation
Admins can create orders on behalf of clients:
1. Click **Create Order**
2. Select the client, product, billing cycle, and domain
3. The system automatically generates a matching invoice and service record

### Auto-Provisioning (WHM/cPanel)
When "Auto-provision" is checked during approval:
- Backend calls WHM's `createacct` API
- Generates a random username and password
- Links the new account back to the service record
- Sends the client a welcome email with login credentials and nameservers

---

## 6. Clients

**Tab:** Clients

Two-level view: a searchable list (ClientManager) and a per-client detail page (AdminClientProfile).

### Client List
- Search by name, email, or company (live search, queries full database)
- Filter by status: Active, Inactive, Suspended
- Each row shows name, email, company, status, and last login

### Client Actions (per row)
| Button | What it does |
|---|---|
| View | Opens the full client profile |
| Edit | Opens edit modal (name, email, phone, company, address, notes, status) |
| Invite | Generates and sends a secure invite link so the client can set their portal password |
| Login As | Impersonates the client — opens their client area in a new tab using a one-time Firebase token |
| Delete | Permanently removes the client record |

### Client Profile (Detail View)
Opened by clicking **View**. Shows four tabs:

**Overview** — Recent services, recent invoices, internal notes, quick stats (active services, outstanding balance, domains, open tickets)

**Services** — All hosting services linked to this client: plan name, domain, type, status, server ID, billing cycle, expiry date

**Invoices** — Full billing history with amounts, due dates, and payment status

**Domains** — Registered domains and their statuses

**Support** — All tickets submitted by this client's email

### Inviting a Client
- Admin clicks Invite → server generates a unique token → client visits `/invite/:token`
- Client can create a password or link an existing Google account to their hosting portal profile

### Impersonation (Login As)
- Admin clicks Login As → server generates a short-lived Firebase custom token → a new tab opens showing the client's exact dashboard view
- Useful for troubleshooting what a client is seeing

---

## 7. Services

**Tab:** Services

The central hub for all hosting service records — shared, VPS, reseller, WordPress, and 20i.

### Filters
**Status pills (top row):**
All Statuses · Active · Pending · Suspended · Expired · Cancelled · ⏳ Expiring (15d)

**Type pills (same row, after divider):**
All Types · Shared · VPS · Reseller · WordPress · 20i

Filters combine — e.g. "Expiring (15d) + VPS" shows only VPS services due in the next 15 days. When any filter is active, the full database is scanned (not just the most recent 200).

### Creating a Service
Click **Add Service** → fill in:
- Client (searchable dropdown)
- Domain, Plan Name, Price, Billing Cycle
- Status, Service Type
- Start Date, Expiry Date
- Notes, cPanel username, Server ID

### Editing a Service
Click the **pencil icon** on any row. The edit form includes a **Service Type dropdown** (Shared / VPS / Reseller / WordPress / 20i) — changing this and saving rewrites both `serviceType` and `planType` in the database so the client area always shows the correct panel.

### Service Actions (per row)
| Button | When visible | What it does |
|---|---|---|
| Provision | Shared/WHM services | Creates a cPanel account via WHM API |
| Logins | VPS services | Opens the VPS credentials modal (IP, SSH user/pass, port, notes) |
| Edit | Always | Opens the edit modal |
| Upgrade | Non-cancelled | Change product/billing cycle |
| Autologin | Has cPanel username | Opens cPanel/WHM/StackCP/WordPress without a password |
| SSL | Provisioned cPanel | One-click free SSL installation |
| Transfer | Always | Move service to a different client |
| Terminate | Always | Remove from database (optionally terminate on server) |

### Assign Service (Import)
Click **Assign Service** to link an existing server account (not yet in the system) to a client:
1. Select server type (WHM or 20i)
2. Select the server
3. System fetches all accounts from that server
4. Pick an account — domain and plan auto-fill
5. Save to create the database record

### VPS Logins Modal
For VPS services, the purple **Logins** button opens a form to store:
- IP Address + Additional IPs
- SSH Username (default: root) and Password
- SSH Port
- Control Panel URL
- Internal notes

These credentials are saved to Firebase and are visible to the client in their VPS Control Panel.

---

## 8. Invoices

**Tab:** Invoices

Full billing management for all client invoices.

### Invoice List
- Shows the 200 most recent invoices
- Search by client name or invoice number
- Filter by status: Paid, Unpaid, Overdue, Cancelled

### Creating an Invoice
1. Click **Create Invoice**
2. Select a client
3. Add one or more line items (description + amount)
4. Set due date and optional notes
5. Save — the system auto-assigns an invoice number (INV-0001 format) and calculates the total

### Invoice Actions
| Action | How |
|---|---|
| View | Eye icon — read-only detail modal with all line items |
| Mark Paid / Unpaid | Checkmark icon — toggles status and sets paidDate automatically |
| Edit | Pencil icon — reopen the edit modal |
| Delete | Trash icon — permanent removal |

### Invoice Fields
`invoiceNumber`, `clientId`, `clientName`, `items[]` (description + amount), `total`, `status`, `dueDate`, `paidDate`, `notes`, `serviceId`, client address fields

---

## 9. Support Tickets

**Tab:** Tickets

Full helpdesk for managing client support conversations.

### Ticket List
- Search by subject, client email, or ticket number
- Filter by Status: Open, Answered, Customer Reply, Closed
- Filter by Department: General, Billing, Technical, Sales, Abuse
- Color-coded priority badges: Low, Medium, High, Urgent

### Viewing a Ticket
Click any ticket to open the full conversation thread — shows the original message and every reply in chronological order, with sender labels (Client vs. Support Team).

### Replying
Type a reply in the text area and click **Send Reply**:
- A new reply is appended to the thread in Firebase
- Ticket status automatically changes to `Answered`

### Status Management
Use the status dropdown in the ticket detail view to manually set: Open, Answered, Customer Reply, Closed.

### Creating a Ticket
Click **New Ticket** to open the creation modal — fill in subject, client name, email, department, priority, and the initial message body. Useful for logging phone or email conversations.

### Deleting a Ticket
Trash icon → confirmation prompt → permanent removal from Firebase.

---

## 10. Domains

**Tab:** Domains

Manages domain name registrations linked to clients.

### Features
- View, search, add, edit, and delete domain records
- Track registration date and expiry date — "Expiring Soon" (within 30 days) and "Expired" badges show automatically
- Manage DNS records (A, AAAA, CNAME, MX, TXT, and more) and nameservers
- Store registrar information, EPP/transfer codes, auto-renewal toggle, WHOIS privacy status
- **Transfer tool** — move a domain from one client to another within the system

---

## 11. Cancellations

**Tab:** Cancellations

Processes termination requests submitted by clients.

### What you see
Each pending cancellation shows the client name, service/domain, their reason, and whether they want **Immediate** cancellation or cancellation at the **End of Billing Cycle**.

### Approving a Cancellation
1. Click **Approve**
2. For cPanel-hosted services, you can trigger WHM to terminate the account (deletes files and emails from the server)
3. The service/domain record status is updated to `cancelled` in the database

### Rejecting
Click **Reject** — the request is dismissed and the service remains active.

---

## 12. Upgrades

**Tab:** Upgrades

Processes plan upgrade requests submitted by clients.

### What you see
A side-by-side comparison of the client's current plan (name, price, billing cycle) vs. the requested new plan.

### Approving an Upgrade
1. Click **Approve**
2. The system updates the service record with the new product and billing cycle
3. WHM's `changepackage` API is called to immediately adjust the cPanel account's resource limits
4. New expiry date is calculated from the new billing cycle
5. The associated upgrade invoice is automatically marked as Paid

### Rejecting
Click **Reject** — the service stays on its current plan.

---

## 13. Products

**Tab:** Products

Defines all the hosting plans available for purchase on the website.

### Product Fields
- **Name, Type** (Shared, Reseller, WordPress, VPS, Cloud, Dedicated, Other)
- **Status** (Active / Inactive)
- **Features list** — bullet points shown on the pricing page (e.g. "Free SSL", "Unlimited Bandwidth")
- **Specs** — disk space, bandwidth, databases, email accounts, domains, subdomains, FTP accounts, SSL certificate, free domain with annual
- **WHM Package** — name of the matching package in WHM for auto-provisioning
- **WordPress Package ID** — for WordPress hosting provisioning
- **Auto Provision** toggle — whether approving an order triggers automatic server account creation
- **Display options** — Is Popular badge, Display on Homepage, custom button text
- **Sort Order** — controls display order on pricing pages

### Billing Cycles & Pricing
Each product can have prices for up to 6 billing cycles:
Monthly · Quarterly · Semi-Annually · Annually · Bi-Annually · Tri-Annually

### Website Sync
Click **Sync from Website** to import plans directly from the public-facing pricing pages, keeping the store and backend in sync.

---

## 14. Promo Codes

**Tab:** Promo Codes

Creates and manages discount codes for the checkout page.

### Promo Code Fields
- **Code** — uppercase alphanumeric string (e.g. SAVE20)
- **Description** — internal note
- **Type** — `percent` (percentage off) or `fixed` (flat amount off)
- **Value** — the discount amount (e.g. 20 for 20% or $20)
- **Active** toggle — enable/disable instantly
- **Max Uses** — optional global usage cap
- **Used Count** — auto-tracked as clients use the code
- **Expires At** — optional expiry date

Changes sync automatically to the backend API (`/api/promo/sync`) so the checkout page always has the latest codes.

---

## 15. Server Manager

**Tab:** Server (Server Manager section)

Manages the list of individual WHM/cPanel and 20i server instances.

### Adding a Server
Click **Add Server** → choose type (WHM or 20i) → enter:
- For **WHM**: Server name, hostname/IP, API token (generated in WHM under Development → API Tokens)
- For **20i**: Server name, API access token

### Server Actions
| Action | What it does |
|---|---|
| Detect Servers | Scans all configured servers and matches existing accounts to service records in the database |
| Fix All Resellers | Scans WHM for reseller accounts and updates the database to mark services correctly |
| WHM Autologin | Generates a secure root login session URL to open WHM directly |

---

## 16. Server Config

**Tab:** Server (Config section)

Global configuration for the default provisioning server and system-wide settings.

### Tabs inside Server Config

**Server Configuration**
- Sets the main WHM server used for all automatic provisioning
- Default packages and nameservers
- View all cPanel accounts currently on the server

**Bank Transfer**
- Configure IBAN, SWIFT/BIC, bank name, account holder name, and instructions shown to clients who pay by bank transfer

**Email (SMTP)**
- Choose between **Customer.io** or **custom SMTP** for outgoing system emails
- Enter host, port, username, password, and from-address

**SolusVM (VPS)**
- API URL and API token for the SolusVM2 integration
- Default Project ID for new VPS provisioning

---

## 17. Email Marketer

**Tab:** Email Marketer

A built-in CRM and bulk email tool — no external service required for basic campaigns.

### Campaign Wizard (4 steps)
1. **Setup** — Campaign name and subject line
2. **Recipients** — Choose "All Contacts", "Clients Only", filter by account status, or paste a custom list of emails
3. **Content** — Write the email body using supported personalization variables: `{{name}}`, `{{email}}`, `{{company}}`, `{{clientArea}}`
4. **Review** — Preview the campaign and send

### System Email Templates
Manage automated emails triggered by platform events:
- Welcome / New Registration
- Email Verification
- Order Confirmation
- Invoice
- cPanel Account Credentials
- Password Reset
- EPP Code Request

### Contact Management
- View all subscribed vs. unsubscribed contacts
- Import contacts via CSV or manual entry

### Campaign Analytics
Each sent campaign shows: recipient count, successful deliveries, failures, and a delivery rate percentage bar.

---

## 18. Payments

**Tab:** Payments

Configures which payment methods are available to clients and what instructions they see.

- Toggle payment methods on/off (Bank Transfer, Mobile Wallets like Nayapay, JazzCash, etc.)
- Write custom payment instructions per method — these appear on the client's invoice page
- Changes take effect immediately for all new invoices

---

## 19. WordPress Hosting

**Tab:** WordPress Hosting

A dedicated manager for WordPress-specific hosting instances that run on the WP agent infrastructure (separate from standard cPanel shared hosting).

### Features
- **Server Health Monitoring** — RAM, CPU, and disk usage per managed server
- **Site Provisioning** — deploy new WordPress sites with a retry mechanism for failed installs
- **Malware Scanner** — lists infected files detected by the agent; admins can Quarantine or Resolve threats per file
- **Site Controls** — Suspend, Unsuspend, or Terminate individual WordPress instances

---

## 20. Automation (Cron Jobs)

**Tab:** Automation

The control panel for all scheduled background tasks that keep the platform running.

### Automated Jobs
| Job | What it does | Default schedule |
|---|---|---|
| Invoice Generator | Creates renewal invoices X days before expiry | Daily |
| Reminder Emails | Sends expiry warning emails (14d, 7d, 3d, 1d before) | Daily |
| Overdue Marker | Flags unpaid invoices as overdue after due date | Daily |
| Auto Suspend | Suspends services unpaid past the grace period | Daily |

### Manual Controls
Each job has a **Run Now** button to trigger it immediately outside the schedule, plus a status indicator for the last run.

### Global Settings
- **Grace Period** — days after expiry before auto-suspend kicks in
- **Invoice Lead Time** — how many days before expiry to generate the renewal invoice
- **Currency Exchange Rate** — USD to local currency rate used in invoice calculations

### Maintenance Tools
- **Fix Zero-Amount Invoices** — scans all invoices with $0 total and recalculates based on the current product catalog and exchange rate

---

## 21. WHMCS Import

**Tab:** WHMCS Import

A one-time migration tool to move data from an existing WHMCS installation into EccoHost.

### How it works
1. Enter your WHMCS API Identifier and Secret
2. Select which data types to import:
   - **Clients** — name, email, company, address, status
   - **Services** — plans, domains, billing cycle, recurring amounts
   - **Invoices** — amounts, due dates, payment status
   - **Domains** — registration and expiry dates
   - **Tickets** — subjects, messages, replies, status
3. Click **Import** — the system fetches records from WHMCS and writes them into Firebase
4. WHMCS statuses (Active, Suspended, etc.) are automatically mapped to EccoHost equivalents

---

## 22. Content Editor

**Tab:** Content Editor

A recursive field editor that lets you change any text or image on the public website without touching code.

- The website content is stored as a JSON structure in Firebase
- The editor renders every key-value pair as an editable input field
- Nested objects expand into sub-editors
- Changes save to Firebase and reflect on the live site immediately

---

## 23. Menu Manager

**Tab:** Menu Manager

A drag-and-drop editor for the site's main navigation menu.

- Reorder menu items by dragging
- Edit link labels and URLs
- Add or remove items
- Changes save to Firebase and update the public site immediately

---

## 24. Live Chat

**Tab:** Live Chat

A real-time support chat interface built directly into the admin panel.

- See all active chat sessions from clients on the public site
- Reply in real-time without leaving the dashboard
- Conversations are stored in Firebase and visible to the client in their chat widget

---

## 25. Settings

**Tab:** Settings

General platform configuration.

### Admin Account
- Update admin email address (uses Firebase `updateEmail`)
- Update admin password (uses Firebase `updatePassword`)

### Currency
- Set the default currency symbol and code displayed across the platform

### Admin Email
- The from-address used in system-generated emails to clients

---

## Data Architecture Summary

All admin data is stored in **Firebase Realtime Database** under `adminData/`:

| Path | Contents |
|---|---|
| `adminData/clients` | All client records |
| `adminData/services` | All hosting service records |
| `adminData/orders` | All purchase orders |
| `adminData/invoices` | All billing invoices |
| `adminData/tickets` | All support tickets |
| `adminData/domains` | All domain records |
| `adminData/products` | Hosting plan catalog |
| `adminData/promoCodes` | Discount codes |
| `adminData/servers` | WHM and 20i server instances |
| `adminData/settings/solusvm` | SolusVM2 API configuration |
| `adminData/services/{id}/vpsLogin` | Per-VPS SSH/IP credentials |
| `adminData/stats` | Cached platform-wide statistics |

The backend Express server (`server/index.js`) acts as a secure proxy between the admin dashboard and external APIs (WHM, 20i, SolusVM2, Customer.io), so API tokens are never exposed to the browser.
