'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Eye, EyeOff, Copy, CheckCircle2, Loader2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { SettingsPanelHead } from './settings-panel-head';

const MASKED = '••••••••••••••••';

/**
 * YCloud connection form. Sibling to the Meta `WhatsAppConfig` panel;
 * the provider toggle in `whatsapp-settings.tsx` swaps between them.
 *
 * Saves through the shared POST /api/whatsapp/config with
 * `provider: 'ycloud'` — the route branches into `saveYCloudConfig`,
 * which encrypts the API key + webhook secret and stores them without
 * any Meta phone_number_id / PIN dance.
 */
export function YCloudConfig() {
  const supabase = createClient();
  const { accountId, loading: authLoading, profileLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const [apiKey, setApiKey] = useState('');
  const [apiKeyEdited, setApiKeyEdited] = useState(false);
  const [fromNumber, setFromNumber] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookSecretEdited, setWebhookSecretEdited] = useState(false);

  const loadedAccountIdRef = useRef<string | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook/ycloud`
      : '';

  const fetchConfig = useCallback(
    async (acctId: string) => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('whatsapp_config')
          .select('provider, ycloud_from, webhook_secret')
          .eq('account_id', acctId)
          .maybeSingle();
        if (error) console.error('YCloud: failed to load config:', error);

        if (data && data.provider === 'ycloud') {
          setConfigured(true);
          setFromNumber(data.ycloud_from || '');
          setApiKey(MASKED);
          setApiKeyEdited(false);
          setWebhookSecret(data.webhook_secret ? MASKED : '');
          setWebhookSecretEdited(false);
        } else {
          setConfigured(false);
          setFromNumber('');
          setApiKey('');
          setApiKeyEdited(false);
          setWebhookSecret('');
          setWebhookSecretEdited(false);
        }
      } catch (err) {
        console.error('YCloud fetchConfig error:', err);
      } finally {
        setLoading(false);
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!accountId) {
      setLoading(false);
      return;
    }
    if (loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    fetchConfig(accountId);
  }, [authLoading, profileLoading, accountId, fetchConfig]);

  async function handleSave() {
    if (!fromNumber.trim()) {
      toast.error('El número remitente (E.164) es obligatorio.');
      return;
    }
    if (!configured && (!apiKey.trim() || !apiKeyEdited)) {
      toast.error('La API key de YCloud es obligatoria.');
      return;
    }

    const payload: Record<string, unknown> = {
      provider: 'ycloud',
      ycloud_from: fromNumber.trim(),
    };

    if (apiKeyEdited && apiKey !== MASKED && apiKey.trim()) {
      payload.api_key = apiKey.trim();
    } else if (!configured) {
      toast.error('Ingresa la API key de YCloud.');
      return;
    }
    // On update without re-entering the key, the server keeps the stored
    // one only if we DON'T send api_key. But saveYCloudConfig requires a
    // key. So require re-entry on update, mirroring the Meta form.
    if (configured && !apiKeyEdited) {
      toast.error('Vuelve a ingresar la API key para guardar cambios.');
      return;
    }

    if (webhookSecretEdited && webhookSecret !== MASKED) {
      payload.webhook_secret = webhookSecret.trim() || null;
    }

    try {
      setSaving(true);
      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'No se pudo guardar la configuración.');
        return;
      }
      toast.success(`YCloud conectado — remitente ${data.ycloud_from}.`);
      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('YCloud save error:', err);
      toast.error('No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  }

  async function copyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('No se pudo copiar.');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
      </div>
    );
  }

  return (
    <div>
      <SettingsPanelHead
        title="YCloud (coexistencia)"
        description="Conecta WhatsApp vía YCloud para usar el número en tu app WhatsApp Business del teléfono y en el CRM a la vez."
      />

      {configured ? (
        <Alert className="mb-5">
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>Conectado por YCloud</AlertTitle>
          <AlertDescription>
            Remitente: {fromNumber}. Para cambiar la API key, reingrésala abajo.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Credenciales de YCloud</CardTitle>
          <CardDescription>
            Consíguelas en el panel de YCloud → Developers → API Keys.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ycloud-key">API Key (X-API-Key)</Label>
            <div className="relative">
              <Input
                id="ycloud-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                placeholder="Pega tu API key de YCloud"
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setApiKeyEdited(true);
                }}
                onFocus={() => {
                  if (apiKey === MASKED) {
                    setApiKey('');
                    setApiKeyEdited(true);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-label={showKey ? 'Ocultar' : 'Mostrar'}
              >
                {showKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ycloud-from">Número remitente (E.164)</Label>
            <Input
              id="ycloud-from"
              value={fromNumber}
              placeholder="+59171234567"
              onChange={(e) => setFromNumber(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              El número de WhatsApp Business que conectaste en YCloud, en
              formato internacional con «+».
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ycloud-secret">
              Secreto del webhook{' '}
              <span className="text-muted-foreground">(opcional)</span>
            </Label>
            <Input
              id="ycloud-secret"
              type="password"
              value={webhookSecret}
              placeholder="Para verificar la firma de los webhooks"
              onChange={(e) => {
                setWebhookSecret(e.target.value);
                setWebhookSecretEdited(true);
              }}
              onFocus={() => {
                if (webhookSecret === MASKED) {
                  setWebhookSecret('');
                  setWebhookSecretEdited(true);
                }
              }}
            />
          </div>

          <div className="space-y-2">
            <Label>URL del webhook (pégala en YCloud)</Label>
            <div className="flex items-center gap-2">
              <Input readOnly value={webhookUrl} className="font-mono text-xs" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyWebhook}
              >
                {copied ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              En YCloud, activa los eventos de mensajes entrantes y, para
              coexistencia, la sincronización de mensajes de la app.
            </p>
          </div>

          <div className="pt-1">
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Guardando…
                </>
              ) : (
                'Guardar YCloud'
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
