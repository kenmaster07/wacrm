// ============================================================
// wacrm Baileys QR companion service.
//
// Holds the actual unofficial WhatsApp multi-device socket
// (@whiskeysockets/baileys) for accounts that picked the "QR (no
// oficial)" provider in wacrm's WhatsApp settings. wacrm itself never
// holds this socket — it's a persistent, stateful connection that
// can't live inside a serverless request/response cycle or run on
// Cloudflare Pages/Workers. This service is the thing that does:
// deploy it somewhere always-on (a small VPS, Fly.io, Railway, a
// Docker host with a persistent volume for SESSIONS_DIR) and point
// wacrm's BAILEYS_SERVICE_URL / BAILEYS_SERVICE_SECRET at it.
//
// wacrm talks to this service over plain HTTP (see
// src/lib/whatsapp/baileys-api.ts on the wacrm side); this service
// talks back to wacrm via two webhooks:
//   - POST {status_webhook_url}  — QR refresh / connection status
//   - POST {message_webhook_url} — inbound customer messages
//
// MVP scope / known limitations (see README.md):
//   - Inbound MEDIA messages are forwarded as text+caption metadata
//     only; the media bytes themselves are not uploaded anywhere yet
//     (needs an object-storage step — a deliberate follow-up, not
//     silently dropped without a comment).
//   - Single process, in-memory session map. Fine for one instance;
//     horizontal scaling would need sessions pinned to an instance
//     (e.g. by account_id hash) or a shared session store.
// ============================================================

import express from 'express';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
import pino from 'pino';
import {
  default as makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';

const PORT = process.env.PORT || 8787;
const SERVICE_SECRET = process.env.BAILEYS_SERVICE_SECRET || '';
const SESSIONS_DIR = process.env.SESSIONS_DIR || './sessions';
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

if (!SERVICE_SECRET) {
  logger.warn(
    'BAILEYS_SERVICE_SECRET is not set — /start and /regenerate are UNAUTHENTICATED. Set it before exposing this service publicly.',
  );
}

/** @type {Map<string, Session>} accountId -> Session */
const sessions = new Map();

function metaPath(accountId) {
  return path.join(SESSIONS_DIR, accountId, 'meta.json');
}

async function saveMeta(accountId, meta) {
  await mkdir(path.join(SESSIONS_DIR, accountId), { recursive: true });
  await writeFile(metaPath(accountId), JSON.stringify(meta, null, 2));
}

async function loadMeta(accountId) {
  try {
    return JSON.parse(await readFile(metaPath(accountId), 'utf8'));
  } catch {
    return null;
  }
}

async function postWebhook(url, serviceToken, body) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      logger.error({ url, status: res.status }, 'webhook push rejected');
    }
  } catch (err) {
    logger.error({ url, err: String(err) }, 'webhook push failed');
  }
}

/**
 * Open (or reopen) the socket for one account. Reused by both /start
 * and /regenerate — the difference is just whether we already have a
 * session in memory to tear down first.
 */
async function openSession(accountId, meta) {
  const { statusWebhookUrl, messageWebhookUrl, serviceToken } = meta;
  const authDir = path.join(SESSIONS_DIR, accountId, 'auth');
  await mkdir(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: logger.child({ accountId }),
    printQRInTerminal: false,
  });

  const session = { sock, statusWebhookUrl, messageWebhookUrl, serviceToken, status: 'pending' };
  sessions.set(accountId, session);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      const qrDataUrl = await QRCode.toDataURL(qr);
      session.status = 'waiting_scan';
      // Baileys rotates the QR roughly every ~20s on its own; we
      // surface that as the expiry so the frontend's countdown lines
      // up with reality instead of a static regenerate button.
      const expiresAt = new Date(Date.now() + 20_000).toISOString();
      await postWebhook(statusWebhookUrl, serviceToken, {
        account_id: accountId,
        status: 'waiting_scan',
        qr_payload: qrDataUrl,
        expires_at: expiresAt,
      });
    }

    if (connection === 'open') {
      const phone = sock.user?.id?.split(':')[0] ?? null;
      session.status = 'connected';
      await postWebhook(statusWebhookUrl, serviceToken, {
        account_id: accountId,
        status: 'connected',
        phone,
      });
      logger.info({ accountId, phone }, 'session connected');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      logger.warn({ accountId, statusCode, loggedOut }, 'connection closed');

      if (loggedOut) {
        session.status = 'failed';
        sessions.delete(accountId);
        await rm(path.join(SESSIONS_DIR, accountId, 'auth'), { recursive: true, force: true });
        await postWebhook(statusWebhookUrl, serviceToken, {
          account_id: accountId,
          status: 'failed',
          error: 'Session was logged out from the phone — scan a new QR to reconnect.',
        });
      } else {
        // Transient disconnect — Baileys convention is to just
        // reopen with the same (still-valid) auth state.
        openSession(accountId, meta).catch((err) =>
          logger.error({ accountId, err: String(err) }, 'reconnect failed'),
        );
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      if (m.key.fromMe || !m.message) continue;
      const from = m.key.remoteJid?.split('@')[0];
      if (!from || m.key.remoteJid?.endsWith('@g.us')) continue; // skip groups for now

      const msg = m.message;
      const text =
        msg.conversation ??
        msg.extendedTextMessage?.text ??
        msg.imageMessage?.caption ??
        msg.videoMessage?.caption ??
        null;
      const mediaType = msg.imageMessage
        ? 'image'
        : msg.videoMessage
          ? 'video'
          : msg.documentMessage
            ? 'document'
            : msg.audioMessage
              ? 'audio'
              : null;

      await postWebhook(messageWebhookUrl, serviceToken, {
        account_id: accountId,
        from,
        message_id: m.key.id,
        sender_name: m.pushName ?? null,
        text: mediaType ? null : text,
        // MVP: media bytes are not uploaded/forwarded yet — see the
        // file header. caption/media_type still let wacrm show
        // *something* meaningful instead of silently dropping the
        // message.
        media_url: null,
        media_type: mediaType,
        caption: mediaType ? text : null,
        sent_at: m.messageTimestamp
          ? new Date(Number(m.messageTimestamp) * 1000).toISOString()
          : null,
      });
    }
  });

  return session;
}

async function closeSession(accountId, { logout = false } = {}) {
  const session = sessions.get(accountId);
  if (session) {
    try {
      if (logout) await session.sock.logout();
      else session.sock.end(undefined);
    } catch (err) {
      logger.warn({ accountId, err: String(err) }, 'error closing socket');
    }
    sessions.delete(accountId);
  }
  if (logout) {
    await rm(path.join(SESSIONS_DIR, accountId), { recursive: true, force: true });
  }
}

// ============================================================
// HTTP API
// ============================================================

const app = express();
app.use(express.json());

function requireServiceSecret(req, res, next) {
  if (!SERVICE_SECRET) return next(); // warned at boot
  const presented = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (presented !== SERVICE_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.post('/sessions/:accountId/start', requireServiceSecret, async (req, res) => {
  const { accountId } = req.params;
  const { status_webhook_url, message_webhook_url, service_token } = req.body || {};
  if (!status_webhook_url || !message_webhook_url || !service_token) {
    return res.status(400).json({
      error: 'status_webhook_url, message_webhook_url, and service_token are required',
    });
  }

  const meta = { statusWebhookUrl: status_webhook_url, messageWebhookUrl: message_webhook_url, serviceToken: service_token };
  await saveMeta(accountId, meta);

  try {
    await closeSession(accountId); // tear down any stale in-memory socket first
    const session = await openSession(accountId, meta);
    res.json({ sessionId: accountId, qrDataUrl: null, expiresAt: null, status: session.status });
  } catch (err) {
    logger.error({ accountId, err: String(err) }, 'start failed');
    res.status(500).json({ error: 'Failed to start session' });
  }
});

app.post('/sessions/:accountId/regenerate', requireServiceSecret, async (req, res) => {
  const { accountId } = req.params;
  const meta = await loadMeta(accountId);
  if (!meta) {
    return res.status(404).json({ error: 'No session started for this account yet' });
  }

  try {
    await closeSession(accountId);
    // Fresh QR = fresh auth attempt. Only wipe stored creds if we
    // never actually connected — a connected session shouldn't lose
    // its pairing just because someone hit "regenerate".
    const session = sessions.get(accountId);
    if (!session || session.status !== 'connected') {
      await rm(path.join(SESSIONS_DIR, accountId, 'auth'), { recursive: true, force: true });
    }
    const opened = await openSession(accountId, meta);
    res.json({ sessionId: accountId, qrDataUrl: null, expiresAt: null, status: opened.status });
  } catch (err) {
    logger.error({ accountId, err: String(err) }, 'regenerate failed');
    res.status(500).json({ error: 'Failed to regenerate session' });
  }
});

app.delete('/sessions/:accountId', requireServiceSecret, async (req, res) => {
  await closeSession(req.params.accountId, { logout: true });
  res.json({ status: 'deleted' });
});

app.post('/sessions/:accountId/send', async (req, res) => {
  const { accountId } = req.params;
  const session = sessions.get(accountId);
  if (!session) {
    return res.status(404).json({ error: 'No active session for this account' });
  }
  const presented = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (presented !== session.serviceToken) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (session.status !== 'connected') {
    return res.status(409).json({ error: 'Session is not connected yet' });
  }

  const { to, text, media_kind, media_url, caption } = req.body || {};
  if (!to) return res.status(400).json({ error: 'to is required' });
  const jid = `${to.replace(/[^\d]/g, '')}@s.whatsapp.net`;

  try {
    let sent;
    if (media_kind && media_url) {
      const key = media_kind; // 'image' | 'video' | 'document' | 'audio'
      sent = await session.sock.sendMessage(jid, {
        [key]: { url: media_url },
        ...(key !== 'audio' && caption ? { caption } : {}),
      });
    } else {
      sent = await session.sock.sendMessage(jid, { text: text || '' });
    }
    res.json({ messageId: sent?.key?.id });
  } catch (err) {
    logger.error({ accountId, err: String(err) }, 'send failed');
    res.status(502).json({ error: 'Failed to send message' });
  }
});

app.get('/healthz', (_req, res) => res.json({ ok: true, sessions: sessions.size }));

app.listen(PORT, () => {
  logger.info(`Baileys QR companion service listening on :${PORT}`);
});
