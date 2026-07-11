/**
 * Feature flag del módulo Flujos v3.
 *
 * Durante la coexistencia (F0–F5), el nuevo módulo vive detrás de este flag
 * y en rutas nuevas (`/flows-v3`), sin tocar el módulo viejo (`/flows`). El
 * sidebar muestra la entrada v3 solo con el flag activo. El MOTOR decide v3
 * vs. viejo por flujo (según `flows.schema_version`), no por este flag —
 * este flag es solo de superficie/UI.
 *
 * `NEXT_PUBLIC_*` se inyecta en build, así que la misma función sirve en
 * cliente y servidor.
 */
export function isFlowsV3Enabled(): boolean {
  return process.env.NEXT_PUBLIC_FLOWS_V3 === 'true';
}
