<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-light.svg">
    <img alt="Nudlers" src="docs/assets/logo-light.svg" width="300">
  </picture>
</div>

<p align="center">
  <strong>Your Personal Finance Command Center for Israeli Banking</strong>
</p>

<p align="center">
  <em>Automatically aggregate, categorize, and analyze your finances from all Israeli banks and credit cards in one beautiful dashboard.</em>
  <br>
  Self-hosted · Source available · Hebrew &amp; English (RTL) · Local-only by design
</p>

<p align="center">
  <a href="https://nudlers.com">Website</a> •
  <a href="#-features">Features</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-supported-institutions">Banks & Cards</a> •
  <a href="#-ai-integrations">AI Integration</a>
</p>

---

## Why Nudlers?

Managing finances across multiple Israeli banks and credit cards is a nightmare. Different apps, different formats, no unified view. **Nudlers solves this.**

| The Problem | The Nudlers Solution |
|-------------|---------------------|
| Scattered data across 5+ apps | One unified dashboard |
| Manual transaction logging | Automatic daily sync |
| Forgotten subscriptions and silent price hikes | Insights inbox flags them automatically |
| No cross-bank insights | AI-powered analysis |
| Time wasted on categorization | Smart auto-categorization |
| Budget overruns noticed too late | Forecast in the budget view and budget status in the daily WhatsApp summary |

---

## ✨ Features

### 📊 Unified Financial Dashboard

See all your money in one place. Nudlers aggregates transactions from every Israeli bank and credit card into a single, beautiful interface.

- **Multi-View Analytics** — Switch between Summary, Budget, Category, Recurring Payment, and Balance Projection views
- **Balance Forecasting** — Predict your future bank balance based on recurring payments and upcoming credit card charges
- **Real-Time Sync** — Background syncing keeps your data fresh automatically
- **Custom Billing Cycles** — Track spending by your credit card billing cycle, not just calendar months
- **Installment Tracking** — Monitor ongoing installments with remaining payments and amounts

### 🧠 Intelligent Auto-Categorization

Stop wasting time manually categorizing transactions. Nudlers learns your spending patterns.

**3-Phase Smart Categorization:**
1. **Rule-Based Matching** — Custom regex patterns for merchants you define
2. **Historical Learning** — Remembers how you categorized "Aroma Coffee" and applies it automatically
3. **Selective Enrichment** — Only fetches additional data when needed, avoiding bot detection

> 95%+ of transactions are categorized automatically after initial setup

### 🔔 Insights — anomalies worth your attention

A dedicated "Insights" view (תובנות) surfaces things that would otherwise hide in the noise. Everything is computed locally, fingerprinted so re-runs don't double-flag, and re-evaluated automatically after each daily sync.

- **Price hikes on subscriptions** — "Apple Music: ₪19.90 → ₪29.90 after 8 stable months." Catches silent price increases that most apps miss because the new amount clusters separately from the historical pattern.
- **New recurring charges** — Surfaces forgotten free trials that quietly turned into monthly charges, on the second or third confirmation.
- **Category spend spikes** — Flags weeks where a category jumps statistically far above its trailing-12-week mean (μ + 2σ). Skips income/refund weeks; requires real history before it'll fire.
- **Daily WhatsApp digest** — High and medium-severity anomalies are folded into the top of the daily summary message, so you see them without opening the app.
- **Inbox actions** — Dismiss, mark "this is normal," or acknowledge — with optimistic updates and rollback on failure.

### 📱 Native WhatsApp Integration

Get your daily financial summary delivered right to WhatsApp — no Twilio, no third-party services.

- **Daily Summaries** — Wake up to yesterday's spending overview, with insight alerts at the top when something fired
- **Restart Notification** — Optional one-shot ping when the app comes back up and the vault is locked, so you know to go unlock it (great for catching unexpected NAS reboots or deploys). When `WEBAUTHN_ORIGIN` is an `https` address, the Telegram message gets **Unlock** and **Open Nudlers** buttons (WhatsApp gets the unlock link as a line of text); otherwise it is plain text. If the passkey does not work inside Telegram's browser, use the passphrase or open the page in your phone's browser
- **Resilient Send Path** — Connection is verified before each send and reconnected automatically if the WhatsApp Web session drifted into a stale state
- **Group Support** — Share summaries with family or partners
- **QR Code Setup** — Connect in seconds, session persists across restarts

### 🤖 AI-Powered Insights

Ask questions about your finances in plain language. Bring your own AI provider — any OpenAI-compatible API works (OpenRouter, OpenAI, Groq, Together, Gemini, LMStudio, Ollama, etc.).

```
"What did I spend on groceries this month?"
"Compare my dining expenses to last month"
"Show me my top 10 expenses"
```

### 🔌 MCP Integration for AI Assistants

Connect Nudlers directly to **Claude**, **Cursor**, or **Gemini** using the Model Context Protocol.

**Quick Setup (localhost, Docker install):**
```json
{
  "mcpServers": {
    "nudlers": {
      "command": "npx",
      "args": ["-y", "supergateway@latest", "--streamableHttp", "http://localhost:3000/api/mcp"]
    }
  }
}
```

Running the development server (`npm run dev`)? Use port `6969` instead of `3000`. **For remote/hosted instances**, replace `localhost:3000` with your server URL (see [MCP Setup](#mcp-for-claude--cursor--gemini) for details).

Now your AI assistant can query your finances, search transactions, and add manual expenses.

### 💰 Smart Budget Management

Set budgets by category and track them in real-time.

- **Visual Progress Bars** — See budget consumption at a glance
- **Left per Day** — What remains of each budget, divided over the days left in the month or billing cycle
- **Period-End Forecast** — Spent so far plus the typical (median) spend in the rest of the last 3 periods; needs those 3 periods of history and starts on day 7
- **Over-Budget Marks** — Categories and totals that are over budget, or expected to pass it, are marked in the budget view

Budgets cover card transactions and manual expenses, not manual income or bank-account debits.
 
### 📈 Smart Balance Projection

Know your future balance before it happens. Nudlers projects your bank balance for the next 30 days.

- **Predictive Analytics** — Combines current balances, detected recurring bank transactions, and upcoming credit card settlements.
- **Visual Trends** — Interactive charts show your balance trajectory and highlight potential risks.
- **Manual Overrides** — Add manual recurring payments (like rent or direct debits) that the system hasn't detected yet.
- **Billing Cycle Awareness** — Intelligently accounts for Israeli credit card billing cycles and settlement dates.
- **Negative Balance Alerts** — Visual indicators catch when your projected balance might drop below zero.

### 🔒 Bank-Grade Security

Your credentials never leave your machine unencrypted.

- **AES-256-GCM Encryption** — Industry-standard encryption for all credentials
- **Local Processing** — No cloud service sees your bank passwords
- **Secure by Design** — Credentials decrypted only at scraping time
- **Memory-Locked Vault** — Mandatory security layer. Your master key exists only in RAM. Even if your server is compromised, credentials remain unreadable without your passphrase
- **Passkey / Biometric Unlock** — Use TouchID, FaceID, or a hardware security key to unlock the vault without typing your passphrase
- **Native 2FA Flows** — Built-in support for OneZero's two-factor authentication and Bank Hapoalim's OTP, no third-party extensions required
- **Zero Telemetry** — No analytics, no remote logs, no "anonymized usage data." If you don't see it in DevTools, it isn't happening

### 🌐 Hebrew & English, with proper RTL

Built for the Israeli banking ecosystem, with first-class support for both languages.

- **Live language switch** — Toggle between עברית and English from the menu; the entire UI flips direction without a reload
- **Real RTL** — Card corners, arrow direction, table alignment, financial number layout — all behave correctly in both directions, not bolt-on right-to-left
- **Hebrew display fonts** — Heebo for the UI, with English text rendering in Inter when the app is in English mode

### 🔒 Memory-Locked Credentials (Vault)

Nudlers uses a **Memory-Locked Vault** for all credential encryption. Your master encryption key is "wrapped" with a passphrase and stored in the database. When the application starts, it remains in a "locked" state until you provide the passphrase (or use a passkey) via the UI.

- **Non-Persistent**: The decrypted key exists only in the application's memory (RAM).
- **Auto-Lock**: If the app restarts or the server reboots, the vault automatically locks.
- **Brute-Force Protected**: Key derivation uses `scrypt` with a custom salt.

#### How It Works

```
┌─────────────────────────────────────────────────────────────┐
│                   First-Time Setup                           │
│                                                             │
│  1. User creates a passphrase (8+ chars)                    │
│  2. Random 256-bit master key is generated                  │
│  3. Master key is wrapped with passphrase (scrypt + AES)    │
│  4. Wrapped key stored in database                          │
│  5. Master key held in memory → vault is unlocked           │
│  6. User optionally registers a passkey (biometric)         │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                   Subsequent Unlocks                         │
│                                                             │
│  Option A: Passkey (default when registered)                │
│    1. Browser triggers WebAuthn challenge                    │
│    2. User authenticates with biometric/security key         │
│    3. Server verifies, retrieves encrypted passphrase        │
│    4. Passphrase unwraps master key → vault unlocked         │
│                                                             │
│  Option B: Passphrase                                       │
│    1. User types passphrase                                 │
│    2. Passphrase derives wrapping key via scrypt             │
│    3. Wrapping key decrypts master key → vault unlocked      │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                   Legacy Migration                           │
│                                                             │
│  If upgrading from env-var encryption:                       │
│    1. UI detects NUDLERS_ENCRYPTION_KEY in environment       │
│    2. Prompts user to create a vault passphrase              │
│    3. All credentials re-encrypted with new master key       │
│    4. Legacy env var can be removed after migration          │
└─────────────────────────────────────────────────────────────┘
```

#### Setup Guide

- **New Installation**: Launch Nudlers. The UI automatically detects that the vault is uninitialized and guides you through creating a passphrase. After setup, you'll be prompted to optionally register a passkey for biometric unlock.
- **Legacy Migration**: If you have `NUDLERS_ENCRYPTION_KEY` set, the UI will guide you through migrating to the vault. All credentials are re-encrypted in a single transaction. You can remove the env var after migration.

#### Passkey Management

- Register multiple passkeys (e.g., laptop fingerprint + phone FaceID)
- View and delete individual passkeys in **Settings → Vault Security**
- When passkeys are registered, the vault defaults to passkey authentication
- You can always switch to passphrase entry by clicking "Use passphrase instead"
- Changing your passphrase invalidates all registered passkeys (re-register required)

#### Environment Variables for Vault

| Variable | Required | Description |
|----------|:--------:|-------------|
| `PASSKEY_ENCRYPTION_SECRET` | Production | **Required if using passkeys in production.** A stable secret used to encrypt the vault passphrase stored in the database. Generate with `openssl rand -base64 32`. **Must never change** — rotating it invalidates all registered passkeys. |
| `WEBAUTHN_RP_ID` | Production | WebAuthn Relying Party ID. Defaults to `localhost`. **Must be set to your domain** (e.g. `nudlers.example.com`) when running behind a reverse proxy or over HTTPS. |
| `WEBAUTHN_ORIGIN` | Production | WebAuthn expected origin. Defaults to the address of the incoming request (e.g. `http://localhost:3000` with Docker, `http://localhost:6969` with `npm run dev`). **Must be set to your full app URL** (e.g. `https://nudlers.example.com`) when running behind a reverse proxy or over HTTPS. Without this, passkey registration/login will fail with an origin mismatch error. An `https` value also adds Unlock / Open buttons to the Telegram vault-locked message (WhatsApp gets the unlock link as a line); without it the message is plain text. |

### 🍓 Runs Anywhere

From powerful servers to a Raspberry Pi — Nudlers adapts to your hardware.

| Mode | Target Hardware | RAM Usage |
|------|----------------|-----------|
| **Normal** | Servers, PCs | 2GB+ |
| **Low** | Synology NAS, QNAP, Raspberry Pi | 512MB+ |

---

## 🏦 Supported Institutions

### Banks
| | | | |
|:---:|:---:|:---:|:---:|
| **Hapoalim** | **Leumi** | **Mizrahi Tefahot** | **Discount** |
| **FIBI** | **Yahav** | **Otsar Hahayal** | **Beinleumi** |
| **Massad** | **Union** | **Jerusalem** | **Pepper** |
| **OneZero** | | | |

> **Native 2FA** is built in for OneZero and Bank Hapoalim's OTP flow — no manual code-typing per sync.

### Credit Cards
| | | | |
|:---:|:---:|:---:|:---:|
| **Visa Cal** | **Max (Leumi Card)** | **Isracard** | **American Express** |

---

## 🚀 Quick Start

### Prerequisites

- **Docker** (recommended) OR Node.js 26+ with PostgreSQL 16+
- **Google Chrome** (for scraping, included in Docker)

### Option 1: Docker (Recommended)

```bash
# Clone the repository
git clone https://github.com/enudler/nudlers.git
cd nudlers

# Configure environment
cp .env_example .env
# Edit .env with your database password

# Start everything
docker-compose up -d
```

Open **http://localhost:3000** and start adding your accounts!

> **Security:** Nudlers has no login of its own. Anyone who can reach its port can read your transactions and account details and change your data. The Docker port is therefore published on `127.0.0.1` only. To use it from other devices, put it behind something that authenticates (a VPN, or a reverse proxy such as Cloudflare Access), or set `NUDLERS_BIND=0.0.0.0` in `.env` on a network where you trust every device. See [Access control](#access-control).

### Option 2: NAS / Server (Pre-built Image)

> The compose file publishes the port on `127.0.0.1` only. To open it from other devices on a network you trust, set `NUDLERS_BIND=0.0.0.0` in `.env`. Read the Security note above first.

For Synology, QNAP, or any server with Docker:

```bash
# Create deployment directory
mkdir nudlers && cd nudlers

# Download production configs
curl -O https://raw.githubusercontent.com/enudler/nudlers/main/docker-compose.prod.yaml
curl -O https://raw.githubusercontent.com/enudler/nudlers/main/.env_example

# Configure and start
cp .env_example .env
# Edit .env with your settings
docker-compose -f docker-compose.prod.yaml up -d
```

Supports both `linux/amd64` and `linux/arm64` architectures.

### Option 3: Manual Installation

```bash
# Clone and install
git clone https://github.com/enudler/nudlers.git
cd nudlers/app
npm ci

# Configure PostgreSQL and .env file
# See Environment Variables section below

# Run
npm run dev
```

---

## ⚙️ Configuration

### Environment Variables

| Variable | Required | Description |
|----------|:--------:|-------------|
| `NUDLERS_DB_USER` | ✅ | PostgreSQL username |
| `NUDLERS_DB_HOST` | ✅ | Database host (`nudlers-db` for Docker) |
| `NUDLERS_DB_NAME` | ✅ | Database name |
| `NUDLERS_DB_PASSWORD` | ✅ | Database password |
| `NUDLERS_DB_PORT` | | Database port (default: `5432`) |
| `RESOURCE_MODE` | | `normal` or `low` (default: `normal`) |
| `NUDLERS_BIND` | | Address the Docker port is published on (default: `127.0.0.1`) |
| `NUDLERS_API_TOKEN` | | When set, every `/api` request needs this bearer token or a Cloudflare Access JWT |
| `NUDLERS_API_URL` | | Where the MCP tools reach the app's own API (default: `http://localhost:$PORT/api`) |
| `MCP_ALLOW_WRITES` | | `false` hides the MCP tool that adds transactions (default: `true`) |
| `MCP_ALLOWED_HOSTS` | | Comma-separated host names the MCP endpoint answers to |

### Access control

Nudlers has no user accounts and no login page. By default the whole API, including the MCP endpoint, answers anyone who can reach the port. The vault protects bank passwords, not your transactions, account numbers or settings.

- **This machine only (default):** the Docker port is bound to `127.0.0.1`, and the database port is not published.
- **Behind Cloudflare Access:** set `CF_ACCESS_AUD` and `CF_ACCESS_TEAM_DOMAIN`. The MCP endpoint then accepts only requests that carry a valid Access JWT.
- **Lock the whole API:** set `NUDLERS_API_TOKEN` (`openssl rand -hex 32`). Every `/api` request must then carry `Authorization: Bearer <token>` or, when Cloudflare Access is configured, a valid Access JWT. `/api/ping` stays open for health checks. The web UI sends no token, so in this mode open it through Cloudflare Access; scripts, gateways and MCP clients that connect directly send the token.

### Upgrading

- **The Docker port is published on `127.0.0.1` only.** To reach Nudlers from other devices on a network you trust, set `NUDLERS_BIND=0.0.0.0`.
- **`/api/mcp` is closed to direct calls once `CF_ACCESS_AUD` is set.** If you call it on your LAN without going through Cloudflare, set `NUDLERS_API_TOKEN` and send it as a bearer token.
- **Scraper debug screenshots moved** from `public/debug/screenshots` to `debug/screenshots`, so they are only served through the API. Old files in the previous folder can be deleted.

### Application Settings

All settings are configurable through the **Settings UI** (gear icon in navigation):

| Category | Settings |
|----------|----------|
| **Language** | Hebrew or English (RTL flips automatically) |
| **Sync** | Enable/disable, sync hour, days to fetch |
| **Display** | Currency, date format, billing cycle start day |
| **Scraper** | Timeout, show browser (debugging), category fetching |
| **AI** | Provider base URL, API key, model slug |
| **WhatsApp** | Enable summary, send hour, recipients, summary mode, restart-locked notification |
| **Vault** | Passphrase, passkeys, change-passphrase |

---

## 🤖 AI Integrations

### Built-in AI Assistant

The built-in chat answers questions about your finances using any OpenAI-compatible AI provider:

- "What's my budget status for groceries?"
- "Show me all transactions from Rami Levy"
- "How much did I spend on dining this month vs last month?"

**Setup:** Open **Settings → AI Provider** and configure:
- **Base URL** — defaults to OpenRouter (`https://openrouter.ai/api/v1`). Presets included for OpenAI, Groq, Together, Gemini, or paste any custom OpenAI-compatible endpoint.
- **API Key** — bearer token for the selected provider.
- **Model** — provider-specific slug (e.g. `google/gemini-2.5-flash`, `openai/gpt-4o-mini`, `anthropic/claude-3.5-sonnet`).

Or via env vars: `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`.

### MCP for Claude / Cursor / Gemini

Nudlers exposes a Model Context Protocol (MCP) endpoint that AI assistants can use directly to query and manage your finances.

The examples below use port `3000`, the Docker install. With the development server (`npm run dev`), use `6969`.

#### Setup for Claude Desktop

Add to `~/.config/claude/claude_desktop_config.json` (macOS/Linux) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "nudlers": {
      "command": "npx",
      "args": ["-y", "supergateway@latest", "--streamableHttp", "http://localhost:3000/api/mcp"]
    }
  }
}
```

#### Setup for Cursor

Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "nudlers": {
      "command": "npx",
      "args": ["-y", "supergateway@latest", "--streamableHttp", "http://localhost:3000/api/mcp"]
    }
  }
}
```

#### Setup for Claude Code

Add to your project's `.mcp.json` or global `~/.claude/mcp.json`:

```json
{
  "mcpServers": {
    "nudlers": {
      "command": "npx",
      "args": ["-y", "supergateway@latest", "--streamableHttp", "http://localhost:3000/api/mcp"]
    }
  }
}
```

#### Remote / Hosted Setup

For Nudlers running on a remote server, NAS, or Docker container, replace the URL:

```json
{
  "mcpServers": {
    "nudlers": {
      "command": "npx",
      "args": ["-y", "supergateway@latest", "--streamableHttp", "https://your-server.com/api/mcp"]
    }
  }
}
```

**Examples:**
- Docker on local network: `http://192.168.1.100:3000/api/mcp`
- Synology NAS: `http://nas.local:3000/api/mcp`

Both need `NUDLERS_BIND=0.0.0.0`.
- Cloud server with HTTPS: `https://nudlers.yourdomain.com/api/mcp`

> **Note:** For HTTPS, ensure your server has a valid SSL certificate. For local network access, use HTTP with your server's IP address.

#### Clients with native HTTP support

The endpoint speaks stateless Streamable HTTP, so these clients can use the URL directly, without `supergateway`:

```bash
# Port 3000 is the Docker install; with "npm run dev" use 6969
# Claude Code
claude mcp add --transport http nudlers http://localhost:3000/api/mcp

# Gemini CLI
gemini mcp add -t http nudlers http://localhost:3000/api/mcp
```

#### Hosted clients (Claude.ai, Gemini web) through Cloudflare Access

Hosted clients call your server from the vendor's cloud, so they need a public HTTPS URL and an OAuth login. The MCP endpoint has no login of its own; Cloudflare Access can provide one:

1. Publish Nudlers on a hostname behind a self-hosted **Cloudflare Access** application, with a policy that allows only you.
2. In the application's **Advanced settings**, turn on **Managed OAuth**.
3. Allow the client's OAuth redirect URIs in the Managed OAuth settings. Gemini web uses `https://oauth-redirect.googleusercontent.com/r/*` and `/a/*`.
4. If you block countries with a WAF rule, exempt `/api/mcp` and `/.well-known/oauth-*` for this hostname: the client's servers call from the vendor's data centers, not from your location.
5. Set these on the Nudlers container, so it verifies that requests really passed through your Access application:

| Variable | Description |
|----------|-------------|
| `CF_ACCESS_AUD` | The Access application's audience (AUD) tag. When set, every MCP request must carry a valid `Cf-Access-Jwt-Assertion`. A client that connects directly, without Cloudflare, needs `NUDLERS_API_TOKEN` as a bearer token. The rest of the API stays open unless `NUDLERS_API_TOKEN` is set. |
| `CF_ACCESS_TEAM_DOMAIN` | Your Access team domain, e.g. `yourteam.cloudflareaccess.com`. |

6. Add `https://your-hostname/api/mcp` as a custom MCP server in the client. If it asks for an OAuth client ID and secret, register a client at your team domain's `/cdn-cgi/access/oauth/registration` endpoint with the redirect URI the client shows you.

#### Available Tools

| Tool | Description |
|------|-------------|
| `get_monthly_summary` | Get financial summary by vendor with income, expenses, and net balance |
| `get_category_expenses` | Get all transactions for a specific category |
| `get_category_breakdown` | Get spending breakdown by category with percentages |
| `get_all_categories` | List all spending categories in the system |
| `search_transactions` | Search transactions by description, vendor, or category |
| `get_all_transactions` | Get all transactions for a time period |
| `get_budgets` | Get budget vs actual spending comparison |
| `get_recurring_payments` | List subscriptions and installment payments |
| `get_balance_projection` | Get daily balance projection for the next 30 days |
| `get_sync_status` | Check sync status for all connected accounts |
| `list_accounts` | List all configured bank accounts and credit cards |
| `add_manual_expense` | Add a manual expense or income transaction |

#### Example Queries

Once connected, you can ask your AI assistant:
- "What did I spend on groceries this month?"
- "Show me my budget status"
- "Add a manual expense: Coffee at Aroma, 25 ILS, today, category Dining"
- "What are my recurring payments?"
- "Search for transactions from Rami Levy"
- "Compare my spending by category"

#### Troubleshooting MCP

**Connection refused:**
```bash
# Port 3000 is the Docker install; with "npm run dev" use 6969
# Verify Nudlers is running
curl http://localhost:3000/api/ping
# Should return: {"status":"ok"}
```

**Test the MCP endpoint:**
```bash
# Port 3000 is the Docker install; with "npm run dev" use 6969
# This should return a JSON list of tools
curl -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

**"supergateway" not found:**
```bash
# Ensure npx is available (comes with Node.js)
npx --version

# Or install supergateway globally
npm install -g supergateway
```

**Wrong port:**
- Development mode uses port `6969`
- Docker production typically uses port `3000`
- Check your `docker-compose.yaml` for port mappings

**Firewall issues (remote access):**
- Ensure the port is accessible from your client machine
- For Docker: check port mappings in `docker-compose.yaml`
- For NAS: check firewall and port forwarding settings

---

## 💡 Smart Categorization Explained

Nudlers uses a unique 3-phase approach to achieve high accuracy while avoiding bot detection:

```
┌─────────────────────────────────────────────────────────────────────┐
│                        PHASE 1: Hybrid Scrape                        │
│  Fetch transactions WITHOUT categories (avoids bot detection)        │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     PHASE 2: Local Matching                          │
│  ┌──────────────────┐    ┌──────────────────────────────────────┐   │
│  │   Custom Rules   │ -> │  If no match, check historical cache │   │
│  │  (Regex-based)   │    │   "Aroma" -> "Dining" (from history) │   │
│  └──────────────────┘    └──────────────────────────────────────┘   │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────────┐
│                  PHASE 3: Selective Enrichment                       │
│  Only for remaining uncategorized: targeted API calls (low risk)     │
└─────────────────────────────────────────────────────────────────────┘
```

This approach provides:
- **Speed** — Most transactions categorized instantly from cache
- **Accuracy** — 95%+ categorization rate
- **Safety** — Minimal API calls prevent account lockouts

---

## 💳 Paying another card company's bill

A Cal card can pay the bill of another card company. Cal lists one large row for it (`ישראכרט גביה`), while the bill's purchases are synced from the other company. Once they are stored, that row counts 0, or only the collection fee above the bill, so the month does not count them twice. Until then it counts in full. The transaction list shows the charged amount beside the counted one.

The rule ([`app/utils/cardBillPayments.js`](app/utils/cardBillPayments.js)):

- The whole name is one of `ישראכרט גביה` (Isracard or Amex), `אמריקן אקספרס גביה` (Amex), `מקס גביה`, `מקס איט גביה` or `לאומי קארד גביה` (Max), also spelled `גבייה`. Only the Isracard wording has been seen; the others are assumed. The row is in shekels and not in installments.
- One card, or all cards of that company, were billed that amount on one day, from 25 days before the Cal row to 5 days after it.
- The fee above the bill is at most ₪100 and at most 10% of the bill. A row below the bill, or further above it, counts in full.

**Overriding it:** edit the price of the row. A price you set is kept by later syncs, including the full amount typed back after the automatic change. The price is not recalculated when the other company's rows are added or deleted later.

Rows that an earlier version saved twice are listed by `node scripts/find-duplicates.js` as `card bill saved twice`. Delete the full-priced one in the app.

---

## 📱 WhatsApp Integration

### How It Works

Nudlers uses a headless browser to connect to WhatsApp Web — no third-party services required.

### Setup

1. Go to **Settings** → **WhatsApp Daily Summary**
2. Click **Start WhatsApp Service**
3. Scan the QR code with your phone (WhatsApp → Linked Devices)
4. Configure recipients (phone numbers or group IDs)
5. Set your preferred delivery time

### Docker Configuration

For Docker deployments, add these to your `docker-compose.yaml`:

```yaml
services:
  nudlers-app:
    volumes:
      - whatsapp-data:/app/.baileys_auth  # Persist Baileys session
    cap_add:
      - SYS_ADMIN
    security_opt:
      - seccomp=unconfined
    shm_size: '2gb'

volumes:
  whatsapp-data:
```

---

## 🛠️ Troubleshooting

### "Block Automation" Errors (Isracard/Max/Amex)

These vendors have aggressive bot detection. Solutions:

1. **Use Low Resource Mode** — Set `RESOURCE_MODE=low` to reduce browser footprint and memory usage
2. **Reduce Sync Days** — Lower `sync_days_back` to 7-14 days
3. **Manual Login** — Log in to the vendor website once to clear notices
4. **Wait** — If blocked, wait 24 hours before retrying

### Chrome Not Found

For custom environments:
```env
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome
```

### WhatsApp QR Code Not Appearing

1. Check browser capabilities in Docker config
2. Ensure `shm_size` is at least `1gb`
3. Check logs: `docker-compose logs -f nudlers-app`

---

## 🏗️ Architecture

```
nudlers/
├── app/                          # Next.js application
│   ├── components/               # React UI components
│   │   ├── CategoryDashboard/    # Main dashboard views
│   │   ├── Layout.tsx            # App shell with navigation
│   │   └── ...
│   ├── pages/
│   │   ├── api/                  # API routes
│   │   │   ├── transactions/     # Transaction CRUD
│   │   │   ├── scrapers/         # Scraper control
│   │   │   ├── reports/          # Financial reports
│   │   │   ├── anomalies/        # Insights inbox + manual evaluator
│   │   │   ├── mcp.ts            # MCP integration endpoint
│   │   │   └── ...
│   │   └── index.tsx
│   ├── scrapers/                 # Bank scraper logic
│   ├── utils/                    # Shared utilities
│   └── styles/                   # Theming (light/dark mode)
├── docker-compose.yaml           # Local development
├── docker-compose.prod.yaml      # Production deployment
└── db-init/                      # Database initialization
```

### Tech Stack

| Layer | Technology |
|-------|------------|
| **Framework** | Next.js 16 (Pages Router) |
| **Language** | TypeScript |
| **Database** | PostgreSQL 16 |
| **UI** | Material-UI v6, CSS Variables |
| **Scraping** | israeli-bank-scrapers, Puppeteer |
| **AI** | OpenAI-compatible (OpenRouter default), MCP SDK |
| **Messaging** | Baileys (WhatsApp), Telegram Bot API |
| **Testing** | Vitest, Playwright |

---

## 🧪 Development

```bash
cd app

# Install dependencies
npm install

# Start development server (port 6969)
npm run dev

# Run tests
npm run test

# Run linter
npm run lint

# Start Storybook (port 6006)
npm run storybook
```

---

## 🔄 Updating

### Docker

```bash
docker-compose pull
docker-compose up -d
```

### Manual

```bash
git pull
cd app
npm install
npm run build
npm start
```

Database migrations run automatically on startup. Back up your database before upgrading.

Two identical purchases on the same day are both kept for Visa Cal, Max, Isracard, Amex and One Zero, which give each purchase its own reference. For all other banks they are still counted as one. Purchases that were merged before upgrading are generally not recovered.

Do not roll back to a version older than the Isracard date fix ([#148](https://github.com/enudler/nudlers/pull/148)): it would import recent Isracard transactions a second time.

---

## 📄 License

**Polyform Noncommercial License 1.0.0**

Free for personal, non-commercial use. For commercial licensing, please contact the author.

See [LICENSE](LICENSE) for full terms.

---

## 🙏 Credits

- **Bank Scraping**: [israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers)
- **UI Framework**: [Material-UI](https://mui.com/)
- **WhatsApp Integration**: [Baileys](https://github.com/WhiskeySockets/Baileys)

---

<p align="center">
  <strong>Take control of your Israeli finances.</strong>
  <br>
  <a href="https://nudlers.com">nudlers.com</a> •
  <a href="https://github.com/enudler/nudlers">Star on GitHub</a> •
  <a href="https://github.com/enudler/nudlers/issues">Report Issues</a>
</p>
