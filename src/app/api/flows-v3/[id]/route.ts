import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';

/**
 * GET /api/flows-v3/[id] — carga un flujo v3 con su `draft_graph`.
 * PUT /api/flows-v3/[id] — guarda el borrador (autoguardado + guardado manual).
 *
 * Solo opera sobre flujos `schema_version = 3` (un id de flujo v1 devuelve
 * 404 aquí). La propiedad se verifica vía RLS: un flujo de otra cuenta no es
 * visible, así que `.maybeSingle()` devuelve null → 404.
 */

/** Validación estructural mínima del grafo antes de persistirlo. La
 *  validación semántica (reglas de nodos) es en vivo en el cliente
 *  (`validateFlowV3Graph`); aquí solo garantizamos que es un objeto grafo
 *  bien formado para no guardar basura en la columna JSONB. */
function isWellFormedGraph(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  const g = v as Record<string, unknown>;
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) return false;
  if (g.entryNodeId !== null && typeof g.entryNodeId !== 'string') return false;
  // Tamaño defensivo: evita que un grafo gigante llene la fila. 5000 nodos
  // es muy por encima de cualquier flujo realista.
  if (g.nodes.length > 5000 || g.edges.length > 20000) return false;
  return true;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { supabase } = await getCurrentAccount();
    const { data, error } = await supabase
      .from('flows')
      .select(
        'id, name, status, schema_version, draft_graph, published_version_id, trigger_type, trigger_config, updated_at',
      )
      .eq('id', id)
      .eq('schema_version', 3)
      .maybeSingle();
    if (error) {
      console.error('[flows-v3 GET id] error:', error);
      return NextResponse.json({ error: 'Error al cargar' }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Flujo no encontrado' }, { status: 404 });
    }
    return NextResponse.json({ flow: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { supabase } = await requireRole('agent');

    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      draft_graph?: unknown;
    } | null;
    if (!body) {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return NextResponse.json(
          { error: 'El nombre no puede estar vacío' },
          { status: 400 },
        );
      }
      patch.name = body.name.trim().slice(0, 120);
    }
    if (body.draft_graph !== undefined) {
      if (!isWellFormedGraph(body.draft_graph)) {
        return NextResponse.json(
          { error: 'draft_graph mal formado' },
          { status: 400 },
        );
      }
      patch.draft_graph = body.draft_graph;
    }

    // RLS + schema_version=3 aseguran que solo se actualice un flujo v3 propio.
    const { data, error } = await supabase
      .from('flows')
      .update(patch)
      .eq('id', id)
      .eq('schema_version', 3)
      .select('id, name, status, updated_at')
      .maybeSingle();

    if (error) {
      console.error('[flows-v3 PUT] error:', error);
      return NextResponse.json({ error: 'Error al guardar' }, { status: 500 });
    }
    if (!data) {
      // No visible (otra cuenta) o no es v3 → 404.
      return NextResponse.json({ error: 'Flujo no encontrado' }, { status: 404 });
    }
    return NextResponse.json({ flow: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
