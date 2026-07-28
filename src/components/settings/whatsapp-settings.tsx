'use client';

import { useEffect, useState } from 'react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { WhatsAppConfig } from './whatsapp-config';
import { YCloudConfig } from './ycloud-config';
import { BaileysQrConfig } from './baileys-qr-config';

type Provider = 'meta' | 'ycloud' | 'baileys_qr';

/**
 * WhatsApp settings shell: a provider toggle over the three connection
 * panels. Meta (Cloud API, the original flow), YCloud (a BSP that
 * supports coexistence), and the unofficial Baileys QR link are
 * mutually exclusive per account, so we show one at a time and default
 * to whichever the account already saved.
 */
export function WhatsAppSettings() {
  const supabase = createClient();
  const { accountId, loading: authLoading, profileLoading } = useAuth();
  const [provider, setProvider] = useState<Provider>('meta');

  useEffect(() => {
    if (authLoading || profileLoading || !accountId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('whatsapp_config')
        .select('provider')
        .eq('account_id', accountId)
        .maybeSingle();
      if (cancelled) return;
      // Only auto-switch away from the default; never force back to
      // Meta so a user mid-configuration on one tab isn't yanked away.
      if (data?.provider === 'ycloud' || data?.provider === 'baileys_qr') {
        setProvider(data.provider);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, profileLoading, accountId, supabase]);

  const tabs: { id: Provider; label: string }[] = [
    { id: 'meta', label: 'Meta Cloud API' },
    { id: 'ycloud', label: 'YCloud (coexistencia)' },
    { id: 'baileys_qr', label: 'QR (no oficial)' },
  ];

  return (
    <div>
      <div
        role="tablist"
        aria-label="Proveedor de WhatsApp"
        className="mb-6 inline-flex rounded-lg border border-border bg-muted/40 p-1"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={provider === t.id}
            onClick={() => setProvider(t.id)}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              provider === t.id
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {provider === 'ycloud' ? (
        <YCloudConfig />
      ) : provider === 'baileys_qr' ? (
        <BaileysQrConfig />
      ) : (
        <WhatsAppConfig />
      )}
    </div>
  );
}
