import { describe, it, expect } from 'vitest';

import { outputPorts, summarize, acceptsInput, isTerminal } from './node-catalog';

describe('flows-v3 node-catalog', () => {
  describe('acceptsInput / isTerminal', () => {
    it('inicio no acepta entrada; el resto sí', () => {
      expect(acceptsInput('inicio')).toBe(false);
      expect(acceptsInput('contenido')).toBe(true);
      expect(acceptsInput('finalizar')).toBe(true);
    });
    it('finalizar y pase_humano son terminales', () => {
      expect(isTerminal('finalizar')).toBe(true);
      expect(isTerminal('pase_humano')).toBe(true);
      expect(isTerminal('contenido')).toBe(false);
    });
  });

  describe('outputPorts', () => {
    it('inicio/contenido tienen un puerto "next"', () => {
      const ports = outputPorts({ id: 'a', type: 'contenido', config: {} });
      expect(ports).toEqual([{ id: 'next', label: 'Siguiente' }]);
    });

    it('finalizar no tiene puertos de salida', () => {
      expect(outputPorts({ id: 'a', type: 'finalizar', config: {} })).toEqual([]);
    });

    it('menú genera un puerto ESTABLE por opción (option_id) + no_reply', () => {
      const ports = outputPorts({
        id: 'a',
        type: 'menu',
        config: {
          options: [
            { option_id: 'pack_b', label: 'Pack B' },
            { option_id: 'pack_full', label: 'Pack Full' },
          ],
        },
      });
      expect(ports.map((p) => p.id)).toEqual([
        'option:pack_b',
        'option:pack_full',
        'no_reply',
      ]);
    });

    it('los ids de puerto del menú NO dependen del índice (reordenar no los cambia)', () => {
      const a = outputPorts({
        id: 'x',
        type: 'menu',
        config: { options: [{ option_id: 'uno', label: 'A' }, { option_id: 'dos', label: 'B' }] },
      });
      const reordered = outputPorts({
        id: 'x',
        type: 'menu',
        config: { options: [{ option_id: 'dos', label: 'B' }, { option_id: 'uno', label: 'A' }] },
      });
      expect(a.find((p) => p.id === 'option:uno')).toBeTruthy();
      expect(reordered.find((p) => p.id === 'option:uno')).toBeTruthy();
    });

    it('condición tiene puertos true/false', () => {
      const ports = outputPorts({ id: 'a', type: 'condicion', config: {} });
      expect(ports.map((p) => p.id)).toEqual(['true', 'false']);
    });

    it('espera fixed → continue; reply → replied/timeout', () => {
      expect(
        outputPorts({ id: 'a', type: 'espera', config: { wait_mode: 'fixed' } }).map((p) => p.id),
      ).toEqual(['continue']);
      expect(
        outputPorts({ id: 'a', type: 'espera', config: { wait_mode: 'reply' } }).map((p) => p.id),
      ).toEqual(['replied', 'timeout']);
    });
  });

  describe('summarize', () => {
    it('contenido resume el texto o null si vacío', () => {
      expect(summarize({ id: 'a', type: 'contenido', config: { text: 'Hola' } })).toBe('Hola');
      expect(summarize({ id: 'a', type: 'contenido', config: { text: '' } })).toBeNull();
    });
    it('espera fixed muestra cantidad + unidad', () => {
      expect(
        summarize({
          id: 'a',
          type: 'espera',
          config: { wait_mode: 'fixed', wait_amount: 2, wait_unit: 'hours' },
        }),
      ).toBe('Esperar 2 horas');
    });
  });
});
