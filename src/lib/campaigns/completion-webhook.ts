import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'

export interface CampaignStats {
  sent: number
  delivered: number
  read: number
  responded: number
  failed: number
  optedOut: number
  revenue: number
}

const TIMEOUT_MS = 5000

/**
 * POST the campaign's ad-hoc `completion_webhook_url` (Video 08 Step
 * 5) once, when a campaign finishes. Deliberately separate from
 * `dispatchWebhookEvent` (`src/lib/webhooks/deliver.ts`) — that system
 * is for endpoints an account registered ahead of time under Settings
 * → Webhooks with a shared secret; this is a one-off URL typed into a
 * single campaign with no secret to sign with. Reuses the same SSRF
 * guard so this ad-hoc path can't be used to probe internal network
 * addresses either.
 */
export async function postCampaignCompletionWebhook(
  db: SupabaseClient,
  campaignId: string,
  url: string,
  status: 'completed' | 'failed' | 'cancelled',
  stats: CampaignStats,
): Promise<void> {
  try {
    if (!(await isDeliverableUrl(url))) {
      console.warn('[campaigns] refusing non-public completion webhook url for', campaignId)
      return
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaignId,
        status,
        stats: {
          sent: stats.sent,
          delivered: stats.delivered,
          read: stats.read,
          responded: stats.responded,
          failed: stats.failed,
          optedOut: stats.optedOut,
          revenue: stats.revenue,
        },
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) {
      console.warn(`[campaigns] completion webhook for ${campaignId} responded ${res.status}`)
    }
  } catch (err) {
    console.warn(
      `[campaigns] completion webhook delivery failed for ${campaignId}:`,
      err instanceof Error ? err.message : err,
    )
  } finally {
    await db
      .from('broadcasts')
      .update({ completion_webhook_sent_at: new Date().toISOString() })
      .eq('id', campaignId)
  }
}
