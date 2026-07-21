'use client';

/**
 * Autoguardado del borrador con debounce.
 *
 * Garantías:
 *  - DEBOUNCE: ediciones rápidas se agrupan (el timer se reinicia en cada
 *    cambio; solo guarda tras ~1.5s de inactividad).
 *  - SERIAL: nunca hay dos PUT en vuelo a la vez → no hay respuestas fuera de
 *    orden que puedan sobrescribir el estado.
 *  - ANTI-STALE: solo marca "guardado" si `revision` no cambió mientras el PUT
 *    estaba en vuelo. Si hubo ediciones nuevas, sigue "guardando" y reintenta.
 *  - Reintenta ante error (el indicador muestra "Error" hasta lograrlo).
 *
 * Devuelve `saveState` (para el indicador) y `saveNow` (guardado manual).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { useFlowEditorStore } from './use-flow-editor-store';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const DEBOUNCE_MS = 1500;
const RETRY_MS = 800;

export function useAutosaveDraft(flowId: string) {
  const dirty = useFlowEditorStore((s) => s.dirty);
  const revision = useFlowEditorStore((s) => s.revision);
  const [saveState, setSaveState] = useState<SaveState>('idle');

  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  const performSave = useCallback(async () => {
    if (inFlightRef.current) return;
    const store = useFlowEditorStore.getState();
    if (!store.dirty) return;

    inFlightRef.current = true;
    const revAtSave = store.revision;
    const graph = store.toGraph();
    setSaveState('saving');
    try {
      const res = await fetch(`/api/flows-v3/${flowId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft_graph: graph }),
      });
      if (!res.ok) throw new Error(`PUT ${res.status}`);
      // Solo limpiar "dirty" si no hubo ediciones nuevas durante el PUT.
      if (useFlowEditorStore.getState().revision === revAtSave) {
        useFlowEditorStore.getState().markSaved();
        setSaveState('saved');
      }
      // Si revision avanzó, dejamos dirty=true; el finally reprograma.
    } catch {
      setSaveState('error');
    } finally {
      inFlightRef.current = false;
      if (useFlowEditorStore.getState().dirty) {
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(performSave, RETRY_MS);
      }
    }
  }, [flowId]);

  // Debounce: reprograma el guardado en cada cambio (dirty/revision).
  useEffect(() => {
    if (!dirty) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(performSave, DEBOUNCE_MS);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [dirty, revision, performSave]);

  // Guardado manual: sin esperar el debounce.
  const saveNow = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    void performSave();
  }, [performSave]);

  // Aviso del navegador si se intenta salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  return { saveState, saveNow };
}
