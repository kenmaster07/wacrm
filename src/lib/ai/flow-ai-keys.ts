import type { SupabaseClient } from '@supabase/supabase-js'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'

/** How long a key sits out after a 429 before it's eligible again. */
const RATE_LIMIT_BACKOFF_MS = 60_000

/**
 * Replace a flow's own API keys — "replace not append", same
 * convention as `ingestDocument`'s chunk re-write. Raw keys are
 * comma-separated in the UI (the ChatPro spec's own input format);
 * blank/duplicate entries are dropped before encrypting.
 */
export async function saveFlowApiKeys(
  db: SupabaseClient,
  flowAiConfigId: string,
  accountId: string,
  rawKeysCommaSeparated: string,
): Promise<{ count: number }> {
  const keys = [...new Set(
    rawKeysCommaSeparated
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean),
  )]

  await db.from('flow_ai_api_keys').delete().eq('flow_ai_config_id', flowAiConfigId)

  if (keys.length === 0) return { count: 0 }

  const rows = keys.map((key) => ({
    flow_ai_config_id: flowAiConfigId,
    account_id: accountId,
    api_key_encrypted: encrypt(key),
  }))
  const { error } = await db.from('flow_ai_api_keys').insert(rows)
  if (error) throw error
  return { count: keys.length }
}

export async function countFlowApiKeys(
  db: SupabaseClient,
  flowAiConfigId: string,
): Promise<number> {
  const { count } = await db
    .from('flow_ai_api_keys')
    .select('id', { count: 'exact', head: true })
    .eq('flow_ai_config_id', flowAiConfigId)
  return count ?? 0
}

export interface RotatedKey {
  id: string
  apiKey: string
}

/**
 * Pick the least-recently-used key that isn't currently rate-limited
 * — naturally round-robins across the pool without a separate cursor
 * column. Returns null when the flow has no own keys (caller should
 * fall back to the account's default key) or every key is currently
 * backed off (caller should also fall back rather than block).
 */
export async function getNextFlowApiKey(
  db: SupabaseClient,
  flowAiConfigId: string,
  excludeKeyId?: string,
): Promise<RotatedKey | null> {
  const nowIso = new Date().toISOString()
  const query = db
    .from('flow_ai_api_keys')
    .select('id, api_key_encrypted')
    .eq('flow_ai_config_id', flowAiConfigId)
    .or(`rate_limited_until.is.null,rate_limited_until.lt.${nowIso}`)
    .order('last_used_at', { ascending: true, nullsFirst: true })
    .limit(excludeKeyId ? 2 : 1)

  const { data } = await query
  const rows = (data ?? []).filter((r) => r.id !== excludeKeyId)
  const row = rows[0]
  if (!row) return null

  await db.from('flow_ai_api_keys').update({ last_used_at: nowIso }).eq('id', row.id)

  try {
    return { id: row.id, apiKey: decrypt(row.api_key_encrypted) }
  } catch (err) {
    console.error('[flow-ai-keys] failed to decrypt key', row.id, err)
    return null
  }
}

export async function markFlowApiKeyRateLimited(
  db: SupabaseClient,
  keyId: string,
): Promise<void> {
  await db
    .from('flow_ai_api_keys')
    .update({ rate_limited_until: new Date(Date.now() + RATE_LIMIT_BACKOFF_MS).toISOString() })
    .eq('id', keyId)
}
