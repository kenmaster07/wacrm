'use client';

/**
 * Editor de Flujos v3. Carga el flujo por id (`GET /api/flows-v3/[id]`) y
 * monta el shell del editor. Gated por el feature flag.
 */

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

import { isFlowsV3Enabled } from '@/lib/flows-v3/feature-flag';
import {
  FlowEditorShell,
  type EditorFlow,
} from '@/components/flows-v3/flow-editor-shell';

export default function FlowV3EditorPage() {
  const params = useParams<{ id: string }>();
  const [flow, setFlow] = useState<EditorFlow | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/flows-v3/${params.id}`);
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error(`Failed: ${res.status}`);
        const json = (await res.json()) as { flow: EditorFlow };
        if (!cancelled) setFlow(json.flow);
      } catch (err) {
        console.error(err);
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  if (!isFlowsV3Enabled()) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          El módulo Flujos v3 no está habilitado en este entorno.
        </p>
        <Link href="/flows" className="text-sm text-primary hover:opacity-80">
          ← Ir a Flujos
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (notFound || !flow) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">Flujo no encontrado.</p>
        <Link href="/flows-v3" className="text-sm text-primary hover:opacity-80">
          ← Volver a Flujos v3
        </Link>
      </div>
    );
  }

  return <FlowEditorShell flow={flow} />;
}
