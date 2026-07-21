import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';
import type { FlowV3Graph } from '@/lib/flows-v3/types';

/**
 * GET  /api/flows-v3 — lista los flujos v3 (schema_version=3) de la cuenta.
 * POST /api/flows-v3 — crea un flujo v3 en borrador.
 *
 * Coexiste con `/api/flows` (v1): son rutas y tablas distintas — v3 solo
 * ve/crea filas con `schema_version = 3`. Usa el cliente RLS (no el admin):
 * las políticas de `035_flows_v3.sql` ya permiten SELECT a miembros e
 * INSERT/UPDATE a rol `agent+`, verificado en staging.
 */

const EMPTY_GRAPH: FlowV3Graph = {
  nodes: [],
  edges: [],
  entryNodeId: null,
  viewport: { x: 0, y: 0, zoom: 1 },
};

export async function GET() {
  try {
    const { supabase } = await getCurrentAccount();
    const { data, error } = await supabase
      .from('flows')
      .select('id, name, status, updated_at')
      .eq('schema_version', 3)
      .order('updated_at', { ascending: false });
    if (error) {
      console.error('[flows-v3 GET] list error:', error);
      return NextResponse.json(
        { error: 'No se pudieron cargar los flujos' },
        { status: 500 },
      );
    }
    return NextResponse.json({ flows: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');

    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
    } | null;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return NextResponse.json(
        { error: 'El nombre del flujo es obligatorio' },
        { status: 400 },
      );
    }
    if (name.length > 120) {
      return NextResponse.json(
        { error: 'El nombre no puede superar los 120 caracteres' },
        { status: 400 },
      );
    }

    const { data, error } = await supabase
      .from('flows')
      .insert({
        account_id: accountId,
        user_id: userId,
        name,
        status: 'draft',
        schema_version: 3,
        // 'manual' es un trigger v1 válido y el default más seguro para un
        // flujo recién creado (no se dispara solo). El editor lo cambia luego.
        trigger_type: 'manual',
        trigger_config: {},
        draft_graph: EMPTY_GRAPH,
      })
      .select('id, name, status, updated_at')
      .single();

    if (error || !data) {
      console.error('[flows-v3 POST] insert error:', error);
      return NextResponse.json(
        { error: error?.message ?? 'No se pudo crear el flujo' },
        { status: 500 },
      );
    }

    return NextResponse.json({ flow: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
