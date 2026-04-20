# Eccohost — Self-Hosting Setup Guide

Follow these steps exactly to get Eccohost running on any server.

---

## Requirements

| Requirement | Version |
|-------------|---------|
| Node.js | 18 or higher |
| npm | 9 or higher |

---

## Step 1 — Download & Extract the Project

Download the project ZIP from Replit and extract it to your server.

```bash
unzip eccohost.zip -d eccohost
cd eccohost
```

---

## Step 2 — Install Dependencies

```bash
npm install
```

---

## Step 3 — Create Your .env File

Copy the example file and fill in your values:

```bash
cp .env.example .env
nano .env
```

### Required Variables (the app will NOT work without these):

#### `ADMIN_SECRET` and `VITE_ADMIN_SECRET`
Generate a strong random string for both. They must be identical.
```bash
# Run this to generate one:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

#### `FIREBASE_DATABASE_URL`
Go to Firebase Console → your project → Realtime Database → copy the URL.
Format: `https://your-project-default-rtdb.firebaseio.com`

#### `FIREBASE_SERVICE_ACCOUNT_JSON`
Go to Firebase Console → Project Settings → Service Accounts → Generate new private key.
Open the downloaded JSON file, copy the entire content, minify it (remove newlines), and paste as the value.
**Important:** the private key contains `\n` characters — keep them as `\n` in the JSON, do not expand them.

#### `API_KEY`
Your DeepSeek API key for the Eccofy AI chatbot.
Get it at: https://platform.deepseek.com

#### `SITE_URL` and `APP_URL`
Your public domain, e.g. `https://eccohost.com`

---

### Optional Variables (features degrade gracefully without these):

| Variable | Feature |
|----------|---------|
| `CUSTOMERIO_API_KEY` | Email marketing platform |
| `WHM_HOST` + `WHM_TOKEN` | cPanel/WHM shared hosting integration (can be set in Admin panel later) |

---

## Step 4 — Build the Frontend

```bash
npm run build
```

This creates a `dist/` folder with the compiled React app.

---

## Step 5 — Start the Server

### For testing:
```bash
npm start
```

The server starts on port 3001 by default and serves the built frontend automatically.

### For production (with PM2 — keeps it running after server restarts):
```bash
npm install -g pm2
pm2 start "npm start" --name eccohost
pm2 save
pm2 startup
```

---

## Step 6 — Nginx Reverse Proxy (Recommended for Production)

If you're putting this behind Nginx, use this config:

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Then get a free SSL certificate:
```bash
apt install certbot python3-certbot-nginx -y
certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

---

## Step 7 — First Login

1. Open your domain in a browser
2. Go to `/admin`
3. Enter your `ADMIN_SECRET` value as the password
4. Configure WHM, pricing, and other settings from the admin panel

---

## All API Endpoints (Reference)

Every route is in `server/index.js`. Here is a summary:

### Public
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/client-ip` | Returns visitor IP |
| GET | `/api/bank-config` | Payment method config |
| GET | `/api/promo/validate` | Validate promo code |
| POST | `/api/chat` | Eccofy AI chatbot |
| POST | `/api/email/send-verification` | Send email verification |
| POST | `/api/email/forgot-password` | Send password reset email |
| POST | `/api/email/welcome` | Send welcome email |
| POST | `/api/client/complete-registration` | Complete client registration |
| POST | `/api/client/wp-autologin` | WP one-click login for clients |
| GET | `/wp-relay/:token` | WordPress login redirect relay |
| GET | `/track/open/:campaignId/:tid` | Email open tracking pixel |
| GET | `/track/click/:campaignId/:tid` | Email click tracking |
| GET | `/unsubscribe` | Unsubscribe page |
| POST | `/api/unsubscribe` | Process unsubscribe |
| GET | `/api/invite/info` | Get invite details |
| POST | `/api/invite/accept` | Accept invite |

### Admin Only (require ADMIN_SECRET header)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/whm/config` | Save WHM config |
| GET/POST/DELETE | `/api/servers` | Manage servers |
| GET | `/api/whm/test` | Test WHM connection |
| GET | `/api/whm/packages` | List WHM packages |
| GET | `/api/whm/accounts` | List WHM accounts |
| POST | `/api/whm/provision` | Provision new hosting account |
| POST | `/api/whm/suspend` | Suspend account |
| POST | `/api/whm/unsuspend` | Unsuspend account |
| POST | `/api/whm/changepassword` | Change cPanel password |
| POST | `/api/whm/install-ssl` | Install SSL on account |
| POST | `/api/whm/changepackage` | Change hosting package |
| POST | `/api/whm/terminate` | Terminate account |
| GET | `/api/whm/autologin` | Admin WP auto-login |
| GET | `/api/admin/payment-methods` | Get payment methods |
| POST | `/api/admin/payment-methods` | Save payment methods |
| POST | `/api/bank-config/sync` | Sync bank config |
| POST | `/api/promo/sync` | Sync promo codes |
| POST | `/api/admin/sync-stats` | Sync dashboard stats |
| POST | `/api/admin/send-invite` | Send staff invite |
| POST | `/api/admin/login-as-client` | Impersonate client |
| GET/POST/DELETE | `/api/admin/email/templates` | Email templates |
| POST | `/api/admin/email/send-custom` | Send custom email |
| POST | `/api/admin/email/send-bulk` | Send bulk campaign |
| GET | `/api/admin/email/campaigns` | List campaigns |
| GET | `/api/admin/email/contacts` | List contacts |
| POST | `/api/admin/email/contacts` | Add contact |
| DELETE | `/api/admin/email/contacts/:id` | Delete contact |
| POST | `/api/admin/email/contacts/import` | Import contacts CSV |
| POST | `/api/whmcs-import/fetch` | Import from WHMCS |
| POST | `/api/whm/detect-servers` | Auto-detect WHM servers |
| GET | `/api/proxy-image` | Image proxy |
| GET | `/api/check-ssl` | Check SSL status |

---

## Troubleshooting

### "Firebase: Error (auth/...)"
→ Your `FIREBASE_SERVICE_ACCOUNT_JSON` is malformed. Make sure it's valid minified JSON with no line breaks outside string values.

### Admin panel shows "Unauthorized"
→ `ADMIN_SECRET` in your `.env` doesn't match `VITE_ADMIN_SECRET`. They must be identical. Rebuild with `npm run build` after changing.

### AI chatbot not responding
→ Check your `API_KEY` is a valid DeepSeek key and has credits.

### Emails not sending
→ The app uses Customer.io for email marketing (`CUSTOMERIO_API_KEY`) and Firebase Auth for transactional emails. Verify both are configured.

### WHM features not working
→ Set `WHM_HOST` and `WHM_TOKEN` in `.env`, or configure them in the Admin panel under Server Settings.
