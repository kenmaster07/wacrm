import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { estimateAudience, type CampaignSegmentType } from '@/lib/campaigns/audience'

/**
 * GET /api/campaigns/estimate?segment_type=...&segment_tag_id=...&segment_flow_id=...&respect_opt_out=true
 *
 * Wizard Step 3's "Calcular alcance" button. Shares the exact resolver
 * `launchCampaign` uses, so the number shown here is the number of
 * recipients that actually get created at launch — no separate
 * estimate logic to drift out of sync (the old broadcast wizard had
 * two independent inline estimates; see step2/step4 in that flow).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const url = new URL(request.url)
    const segmentType = (url.searchParams.get('segment_type') ?? 'all') as CampaignSegmentType
    const segmentTagId = url.searchParams.get('segment_tag_id')
    const segmentFlowId = url.searchParams.get('segment_flow_id')
    const respectOptOut = url.searchParams.get('respect_opt_out') !== 'false'

    const count = await estimateAudience(supabase, accountId, {
      segmentType,
      segmentTagId,
      segmentFlowId,
      respectOptOut,
    })
    return NextResponse.json({ estimated_reach: count })
  } catch (err) {
    return toErrorResponse(err)
  }
}
