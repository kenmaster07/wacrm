'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { QrCode, Loader2, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

type SessionStatus = 'pending' | 'waiting_scan' | 'connected' | 'expired' | 'failed';

interface QrSessionRow {
  status: SessionStatus;
  qr_payload: string | null;
  expires_at: string | null;
  phone: string | null;
  last_error: string | null;
}

const POLL_INTERVAL_MS = 2500;

/**
 * Unofficial WhatsApp QR link (Baileys-style multi-device pairing) —
 * ChatPro Video 10 "Vinculación Segura" panel. Sibling to
 * `WhatsAppConfig` (Meta) and `YCloudConfig`; the provider toggle in
 * `whatsapp-settings.tsx` swaps between them.
 *
 * Unlike the other two, this provider has no credentials form — the
 * account's WhatsApp session lives entirely in the companion service
 * (services/baileys-qr/), which wacrm only orchestrates over HTTP.
 * This component starts a session, then polls `whatsapp_qr_sessions`
 * directly (readable under RLS) for the live QR + status the
 * companion service pushes via its status webhook.
 */
export function BaileysQrConfig() {
  const supabase = createClient();
  const { accountId, loading: authLoading, profileLoading } = useAuth();

  const [starting, setStarting] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [session, setSession] = useState<QrSessionRow | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchSession = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from('whatsapp_qr_sessions')
      .select('status, qr_payload, expires_at, phone, last_error')
      .eq('account_id', accountId)
      .maybeSingle();
    setSession(data);
  }, [accountId, supabase]);

  useEffect(() => {
    if (authLoading || profileLoading || !accountId) return;
    fetchSession();
    pollRef.current = setInterval(fetchSession, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [authLoading, profileLoading, accountId, fetchSession]);

  // Expiration countdown, ticked locally between polls.
  useEffect(() => {
    if (!session?.expires_at || session.status !== 'waiting_scan') {
      setSecondsLeft(null);
      return;
    }
    const update = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(session.expires_at!).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(diff);
    };
    update();
    const tick = setInterval(update, 1000);
    return () => clearInterval(tick);
  }, [session?.expires_at, session?.status]);

  const handleGenerate = useCallback(async () => {
    setStarting(true);
    try {
      const res = await fetch('/api/whatsapp/qr/start', { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo iniciar la sesión');
        return;
      }
      toast.success('Generando código QR…');
      fetchSession();
    } catch {
      toast.error('No se pudo iniciar la sesión');
    } finally {
      setStarting(false);
    }
  }, [fetchSession]);

  const handleRegenerate = useCallback(async () => {
    setRegenerating(true);
    try {
      const res = await fetch('/api/whatsapp/qr/regenerate', { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error ?? 'No se pudo regenerar el QR');
        return;
      }
      fetchSession();
    } catch {
      toast.error('No se pudo regenerar el QR');
    } finally {
      setRegenerating(false);
    }
  }, [fetchSession]);

  const status = session?.status;
  const minutes = secondsLeft !== null ? Math.floor(secondsLeft / 60) : null;
  const seconds = secondsLeft !== null ? secondsLeft % 60 : null;

  return (
    <div className="space-y-4">
      <Alert className="border-amber-500/30 bg-amber-500/10">
        <AlertTriangle className="h-4 w-4 text-amber-500" />
        <AlertTitle className="text-amber-500">Conexión no oficial</AlertTitle>
        <AlertDescription className="text-muted-foreground">
          Este método usa vinculación tipo WhatsApp Web (multi-dispositivo), no la
          Cloud API oficial de Meta. WhatsApp puede bloquear el número si detecta
          uso automatizado no oficial. Úsalo bajo tu propio riesgo — Meta Cloud
          API o YCloud son las opciones recomendadas para producción.
        </AlertDescription>
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-foreground">Vinculación Segura</CardTitle>
            <CardDescription>Escanea con tu WhatsApp</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4">
            {status === 'connected' ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <CheckCircle2 className="h-10 w-10 text-primary" />
                <p className="text-sm font-medium text-foreground">Conectado</p>
                {session?.phone && (
                  <p className="text-xs text-muted-foreground">+{session.phone}</p>
                )}
              </div>
            ) : status === 'waiting_scan' && session?.qr_payload ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={session.qr_payload}
                  alt="Código QR de WhatsApp"
                  className="h-48 w-48 rounded-lg border border-border bg-white p-2"
                />
                {secondsLeft !== null && (
                  <p className="text-sm text-muted-foreground">
                    Expira en: {minutes}:{String(seconds).padStart(2, '0')}
                  </p>
                )}
              </>
            ) : starting || status === 'pending' ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-sm">Conectando con el motor… generando código QR</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
                <QrCode className="h-10 w-10" />
                <p className="text-sm">Sin sesión activa</p>
              </div>
            )}

            {session?.last_error && (
              <p className="text-xs text-red-400">{session.last_error}</p>
            )}

            {status === 'connected' ? null : (
              <Button
                variant="outline"
                size="sm"
                disabled={regenerating || (!session && starting)}
                onClick={handleRegenerate}
                className="border-border text-foreground hover:bg-muted"
              >
                {regenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Regenerar QR
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-foreground">Vincula tu WhatsApp</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="space-y-2 text-sm text-muted-foreground">
              <li>1. Abre WhatsApp en tu teléfono</li>
              <li>2. Ve a Configuración</li>
              <li>3. Toca &quot;Vincular dispositivo&quot;</li>
              <li>4. Escanea el código QR</li>
            </ol>
            <Button
              onClick={handleGenerate}
              disabled={starting || status === 'connected'}
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {starting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              Generar QR
            </Button>
            <Button
              variant="outline"
              onClick={fetchSession}
              className="w-full border-border text-foreground hover:bg-muted"
            >
              Verificar estado
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
