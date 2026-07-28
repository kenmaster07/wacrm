import { describe, it, expect, vi } from 'vitest'
import { resolveSpintax, interpolateCardVariables, resolveCardForRecipient } from './message'

describe('resolveSpintax', () => {
  it('picks one branch from each {a|b|c} placeholder', () => {
    for (let i = 0; i < 20; i++) {
      const result = resolveSpintax('{hola|hey|buenas}')
      expect(['hola', 'hey', 'buenas']).toContain(result)
    }
  })

  it('leaves text with no placeholders untouched', () => {
    expect(resolveSpintax('mensaje normal')).toBe('mensaje normal')
  })

  it('resolves multiple independent placeholders', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.99)
    expect(resolveSpintax('{a|b} y {c|d}')).toBe('a y d')
    spy.mockRestore()
  })
})

describe('interpolateCardVariables', () => {
  it('replaces +nombre, +tel, +empresa', () => {
    const result = interpolateCardVariables('hola +nombre de +empresa, tel +tel', {
      nombre: 'Ana',
      tel: '+51999999999',
      empresa: 'Acme',
    })
    expect(result).toBe('hola Ana de Acme, tel +51999999999')
  })

  it('falls back to a friendly default when nombre is missing', () => {
    expect(interpolateCardVariables('hola +nombre', {})).toBe('hola ahí')
  })

  it('replaces +saludo with the given greeting', () => {
    expect(interpolateCardVariables('+saludo!', { saludo: 'Buenos días' })).toBe('Buenos días!')
  })
})

describe('resolveCardForRecipient', () => {
  it('interpolates variables before resolving spintax', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    const result = resolveCardForRecipient(
      { text: 'hola +nombre, {tenemos algo para ti|una oferta especial}' },
      { nombre: 'Luis' },
    )
    expect(result.text).toBe('hola Luis, tenemos algo para ti')
    spy.mockRestore()
  })

  it('preserves media_url', () => {
    const result = resolveCardForRecipient(
      { text: 'hola', media_url: 'https://example.com/img.png' },
      {},
    )
    expect(result.media_url).toBe('https://example.com/img.png')
  })
})
