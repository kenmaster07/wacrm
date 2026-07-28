export interface MessageCardDraft {
  text: string
  media_url?: string | null
}

export interface CampaignDraft {
  id: string
  name: string
  campaign_type: 'broadcast' | 'sequence' | 'ab_test'
  event_trigger: string | null
  message_cards: MessageCardDraft[]
  segment_type: 'all' | 'active_conversation' | 'inactive_30d' | 'by_tag'
  segment_tag_id: string | null
  segment_flow_id: string | null
  respect_opt_out: boolean
  delay_min_seconds: number
  delay_max_seconds: number
  daily_limit: number
  send_window_start: string | null
  send_window_end: string | null
  smart_reply_enabled: boolean
  smart_reply_keywords: string[]
  smart_reply_flow_id: string | null
  completion_webhook_url: string | null
}

export const EMPTY_CAMPAIGN_DRAFT: Omit<CampaignDraft, 'id'> = {
  name: '',
  campaign_type: 'broadcast',
  event_trigger: null,
  message_cards: [{ text: '' }],
  segment_type: 'all',
  segment_tag_id: null,
  segment_flow_id: null,
  respect_opt_out: true,
  delay_min_seconds: 30,
  delay_max_seconds: 90,
  daily_limit: 0,
  send_window_start: null,
  send_window_end: null,
  smart_reply_enabled: false,
  smart_reply_keywords: [],
  smart_reply_flow_id: null,
  completion_webhook_url: null,
}

export interface StepProps {
  draft: CampaignDraft
  update: (patch: Partial<CampaignDraft>) => void;
  onNext: () => void;
  onBack: () => void;
}
