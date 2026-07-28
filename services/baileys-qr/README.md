# wacrm Baileys QR companion service

Holds the unofficial WhatsApp multi-device socket
([@whiskeysockets/baileys](https://github.com/WhiskeySockets/Baileys)) for
accounts that pick the **"QR (no oficial)"** provider in wacrm's WhatsApp
settings. This is deliberately a *separate* deployable from wacrm itself —
wacrm's Next.js app is deployed to Cloudflare and stays fully stateless;
this service is the one thing in the whole system that needs to be
always-on with a persistent disk.

## Why this is a separate service

- Baileys needs a long-lived WebSocket connection to WhatsApp's
  multi-device relay. That cannot live inside a Cloudflare Pages
  Function / Next.js API route — those are request/response, not
  long-running processes.
- Session credentials (`SESSIONS_DIR/<accountId>/auth/`) must persist
  across restarts on a real disk/volume, which Cloudflare's compute
  doesn't offer.

## ⚠️ This is an unofficial connection method

Baileys is not the sanctioned WhatsApp Cloud API. WhatsApp can and does
ban numbers it detects using unofficial multi-device clients for
automation. Only enable this provider for accounts that have explicitly
accepted that risk — Meta Cloud API or YCloud (both already built into
wacrm) are the supported, low-risk paths.

## Deploying

Any host that gives you an always-on Node process **and** a persistent
volume works: a small VPS with `pm2`/`systemd`, Fly.io, Railway, a Docker
host, etc. It will **not** work on Cloudflare Pages/Workers, Vercel
serverless functions, or any other request/response-only platform.

```bash
cd services/baileys-qr
npm install
cp .env.example .env   # fill in BAILEYS_SERVICE_SECRET
npm start
```

Mount `SESSIONS_DIR` (default `./sessions`) on a persistent volume in
production — losing it forces every connected account to re-scan.

## Wiring it to wacrm

On the wacrm side (the Next.js app), set:

```
BAILEYS_SERVICE_URL=https://your-baileys-service.example.com
BAILEYS_SERVICE_SECRET=<same value as this service's .env>
```

wacrm calls `POST /sessions/:accountId/start` and
`/sessions/:accountId/regenerate` (authenticated with
`BAILEYS_SERVICE_SECRET`) to open a session, and this service calls back
into wacrm's `/api/whatsapp/webhook/baileys-status` and
`/api/whatsapp/webhook/baileys` (authenticated with a per-account token
minted by wacrm at `start` time) to push QR codes, connection status, and
inbound messages.

## Known MVP limitations

- **Inbound media is not forwarded as bytes yet.** Captions and the
  media type are forwarded so wacrm can show *something*, but the actual
  image/video/document/audio content isn't uploaded anywhere. Wiring
  this up needs an object-storage upload step (e.g. into wacrm's
  existing `media-assets` bucket) — a deliberate follow-up, not
  something silently dropped.
- **Single process, in-memory session map.** Fine for one instance.
  Horizontal scaling would need sessions pinned to a specific instance
  or a shared session store — not implemented here.
- **Groups are skipped.** Only 1:1 conversations are forwarded, matching
  wacrm's existing contact/conversation model everywhere else.
