import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: visibleFlow } = await supabase
    .from('flows')
    .select('id')
    .eq('id', id)
    .maybeSingle()
  if (!visibleFlow) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const admin = supabaseAdmin()
  const { data: original, error: flowErr } = await admin
    .from('flows')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (flowErr) {
    return NextResponse.json({ error: flowErr.message }, { status: 500 })
  }
  if (!original) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const { data: copy, error: copyErr } = await admin
    .from('flows')
    .insert({
      user_id: user.id,
      account_id: original.account_id,
      name: `${original.name} (copia)`,
      description: original.description,
      status: 'draft',
      trigger_type: original.trigger_type,
      trigger_config: original.trigger_config,
      entry_node_id: original.entry_node_id,
      fallback_policy: original.fallback_policy,
    })
    .select()
    .single()
  if (copyErr || !copy) {
    return NextResponse.json(
      { error: copyErr?.message ?? 'copy failed' },
      { status: 500 },
    )
  }

  const { data: nodes, error: nodesErr } = await admin
    .from('flow_nodes')
    .select('node_key, node_type, config, position_x, position_y')
    .eq('flow_id', id)
    .order('created_at', { ascending: true })
  if (nodesErr) {
    await admin.from('flows').delete().eq('id', copy.id)
    return NextResponse.json({ error: nodesErr.message }, { status: 500 })
  }

  if (nodes && nodes.length > 0) {
    const { error: insertErr } = await admin.from('flow_nodes').insert(
      nodes.map((node) => ({
        flow_id: copy.id,
        node_key: node.node_key,
        node_type: node.node_type,
        config: node.config,
        position_x: node.position_x ?? 0,
        position_y: node.position_y ?? 0,
      })),
    )
    if (insertErr) {
      await admin.from('flows').delete().eq('id', copy.id)
      return NextResponse.json({ error: insertErr.message }, { status: 500 })
    }
  }

  return NextResponse.json({ flow: copy }, { status: 201 })
}
