import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

function safeFilename(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'flujo'
  )
}

export async function GET(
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

  const [{ data: flow, error: flowErr }, { data: nodes, error: nodesErr }] =
    await Promise.all([
      supabase.from('flows').select('*').eq('id', id).maybeSingle(),
      supabase
        .from('flow_nodes')
        .select('node_key, node_type, config, position_x, position_y')
        .eq('flow_id', id)
        .order('created_at', { ascending: true }),
    ])

  if (flowErr) {
    return NextResponse.json({ error: flowErr.message }, { status: 500 })
  }
  if (nodesErr) {
    return NextResponse.json({ error: nodesErr.message }, { status: 500 })
  }
  if (!flow) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const payload = {
    schema: 'wacrm.flow.export.v1',
    exported_at: new Date().toISOString(),
    flow: {
      name: flow.name,
      description: flow.description,
      status: flow.status,
      trigger_type: flow.trigger_type,
      trigger_config: flow.trigger_config,
      entry_node_id: flow.entry_node_id,
      fallback_policy: flow.fallback_policy,
    },
    nodes: nodes ?? [],
  }

  return NextResponse.json(payload, {
    headers: {
      'Content-Disposition': `attachment; filename="${safeFilename(flow.name)}.json"`,
    },
  })
}
