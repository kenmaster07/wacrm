import type { SupabaseClient } from '@supabase/supabase-js';

interface UpsertCommerceDealArgs {
  db: SupabaseClient;
  accountId: string;
  userId: string;
  contactId: string | null;
  conversationId: string | null;
  title: string;
  value?: number | null;
  currency?: string | null;
  notes?: string | null;
  status: 'open' | 'won';
  tagName: string;
  /** Video 5's 3 sales-report categories — carried onto the deal so
   *  pipeline-level reporting can group by it too. */
  paymentType?: 'normal' | 'upsell' | 'remarketing';
}

export async function upsertCommerceDeal({
  db,
  accountId,
  userId,
  contactId,
  conversationId,
  title,
  value,
  currency,
  notes,
  status,
  tagName,
  paymentType,
}: UpsertCommerceDealArgs): Promise<string | null> {
  if (!contactId) return null;

  const { pipelineId, stageId } = await ensureSalesPipeline(db, accountId, userId);
  const { data: existing } = await db
    .from('deals')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .neq('status', 'lost')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const dealPatch = {
    pipeline_id: pipelineId,
    stage_id: stageId,
    conversation_id: conversationId,
    title,
    value: value ?? 0,
    currency: currency || 'USD',
    notes,
    status,
    payment_type: paymentType ?? null,
    updated_at: new Date().toISOString(),
  };

  let dealId: string | null = null;
  if (existing?.id) {
    const { data } = await db
      .from('deals')
      .update(dealPatch)
      .eq('id', existing.id)
      .select('id')
      .maybeSingle();
    dealId = (data?.id as string | undefined) ?? existing.id;
  } else {
    const { data } = await db
      .from('deals')
      .insert({
        ...dealPatch,
        account_id: accountId,
        user_id: userId,
        contact_id: contactId,
      })
      .select('id')
      .maybeSingle();
    dealId = (data?.id as string | undefined) ?? null;
  }

  await tagContact(db, accountId, userId, contactId, tagName);
  return dealId;
}

async function ensureSalesPipeline(
  db: SupabaseClient,
  accountId: string,
  userId: string,
): Promise<{ pipelineId: string; stageId: string }> {
  const { data: existingPipeline } = await db
    .from('pipelines')
    .select('id')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  let pipelineId = existingPipeline?.id as string | undefined;
  if (!pipelineId) {
    const { data: pipeline, error } = await db
      .from('pipelines')
      .insert({ account_id: accountId, user_id: userId, name: 'Ventas WhatsApp' })
      .select('id')
      .single();
    if (error || !pipeline?.id) throw new Error(error?.message || 'pipeline create failed');
    pipelineId = pipeline.id as string;
  }

  const { data: existingStage } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', pipelineId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existingStage?.id) {
    return { pipelineId, stageId: existingStage.id as string };
  }

  const { data: stage, error } = await db
    .from('pipeline_stages')
    .insert({
      pipeline_id: pipelineId,
      name: 'Venta detectada',
      position: 0,
      color: '#22c55e',
    })
    .select('id')
    .single();
  if (error || !stage?.id) throw new Error(error?.message || 'stage create failed');
  return { pipelineId, stageId: stage.id as string };
}

async function tagContact(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  contactId: string,
  name: string,
) {
  const { data: existingTag } = await db
    .from('tags')
    .select('id')
    .eq('account_id', accountId)
    .ilike('name', name)
    .limit(1)
    .maybeSingle();

  let tagId = existingTag?.id as string | undefined;
  if (!tagId) {
    const { data: tag, error } = await db
      .from('tags')
      .insert({ account_id: accountId, user_id: userId, name, color: '#22c55e' })
      .select('id')
      .single();
    if (error || !tag?.id) throw new Error(error?.message || 'tag create failed');
    tagId = tag.id as string;
  }

  await db
    .from('contact_tags')
    .upsert({ contact_id: contactId, tag_id: tagId }, { onConflict: 'contact_id,tag_id' });
}
