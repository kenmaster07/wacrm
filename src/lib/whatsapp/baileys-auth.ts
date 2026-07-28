// Shared auth check for the two companion-service → wacrm callbacks
// (webhook/baileys-status, webhook/baileys). The companion service
// re-presents the per-account service token wacrm minted at
// `qr/start` time (stored encrypted in whatsapp_config.access_token
// for baileys_qr rows) as a Bearer header — this proves the caller is
// the account's own session, not another account's or a random
// client that discovered the URL.

import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from '@/lib/whatsapp/encryption';

export async function verifyBaileysServiceAuth(
  db: SupabaseClient,
  accountId: string,
  authHeader: string | null,
): Promise<boolean> {
  const presented = authHeader?.replace(/^Bearer\s+/i, '').trim();
  if (!presented) return false;

  const { data: config } = await db
    .from('whatsapp_config')
    .select('access_token')
    .eq('account_id', accountId)
    .eq('provider', 'baileys_qr')
    .maybeSingle();
  if (!config?.access_token) return false;

  try {
    const expected = decrypt(config.access_token);
    return expected === presented;
  } catch {
    return false;
  }
}
