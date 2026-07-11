'use client';

/**
 * Administración de Flujos v3 (andamiaje F0).
 *
 * En F0 es un placeholder detrás del feature flag. La lista real (KPIs,
 * carpetas, buscador, filtro por bot, tabla con acciones, plantillas) se
 * construye en F5. No toca el módulo viejo (`/flows`).
 */

import Link from 'next/link';
import { Workflow, Plus } from 'lucide-react';

import { isFlowsV3Enabled } from '@/lib/flows-v3/feature-flag';
import { Button } from '@/components/ui/button';

export default function FlowsV3Page() {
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

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">Flujos</h1>
            <span className="inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
              v3
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Nuevo constructor visual de flujos. Andamiaje en curso — la
            administración completa llega en fases posteriores.
          </p>
        </div>
        <Button disabled>
          <Plus className="h-4 w-4" />
          Crear flujo
        </Button>
      </header>

      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
          <Workflow className="h-6 w-6 text-muted-foreground" />
        </div>
        <h2 className="mt-4 text-base font-medium text-foreground">
          Editor v3 disponible para pruebas
        </h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          El lienzo del editor ya está montado. Abre un flujo de prueba para
          probar el canvas, la conexión de nodos, deshacer/rehacer y copiar/pegar.
        </p>
        <Button className="mt-5" render={<Link href="/flows-v3/demo/edit" />}>
          Abrir editor de prueba
        </Button>
      </div>
    </div>
  );
}
