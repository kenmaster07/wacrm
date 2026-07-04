import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  toE164Plus,
  ycloudSendText,
  ycloudSendMedia,
  ycloudSendTemplate,
} from './ycloud-api'

const SEND_URL = 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly'

function okResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function errorResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Parse the body the code passed to fetch on its first call. */
function sentBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const [, init] = fetchMock.mock.calls[0]
  return JSON.parse((init as RequestInit).body as string)
}

describe('toE164Plus', () => {
  it('adds a leading + to digits-only numbers', () => {
    expect(toE164Plus('59171234567')).toBe('+59171234567')
  })
  it('is idempotent when already prefixed / formatted', () => {
    expect(toE164Plus('+591 7123 4567')).toBe('+59171234567')
  })
  it('returns empty string for empty input', () => {
    expect(toE164Plus('')).toBe('')
  })
})

describe('ycloudSendText', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(okResponse({ id: 'wamid.ABC' }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to sendDirectly with the X-API-Key header', async () => {
    await ycloudSendText({
      apiKey: 'key_123',
      from: '59170000000',
      to: '59171234567',
      text: 'Hola',
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(SEND_URL)
    expect((init as RequestInit).method).toBe('POST')
    const headers = (init as RequestInit).headers as Record<string, string>
    expect(headers['X-API-Key']).toBe('key_123')
  })

  it('builds a text body with + prefixed E.164 numbers', async () => {
    await ycloudSendText({
      apiKey: 'k',
      from: '59170000000',
      to: '59171234567',
      text: 'Hola',
    })
    expect(sentBody(fetchMock)).toEqual({
      from: '+59170000000',
      to: '+59171234567',
      type: 'text',
      text: { body: 'Hola' },
    })
  })

  it('adds a context field when replying to a wamid', async () => {
    await ycloudSendText({
      apiKey: 'k',
      from: '59170000000',
      to: '59171234567',
      text: 'Hi',
      contextWamid: 'wamid.PREV',
    })
    expect(sentBody(fetchMock).context).toEqual({ message_id: 'wamid.PREV' })
  })

  it('returns wamid when present, preferring it over id', async () => {
    fetchMock.mockResolvedValueOnce(
      okResponse({ id: 'res_1', wamid: 'wamid.XYZ' }),
    )
    const r = await ycloudSendText({
      apiKey: 'k',
      from: '1',
      to: '2',
      text: 't',
    })
    expect(r.messageId).toBe('wamid.XYZ')
  })

  it('throws with YCloud error message on non-2xx', async () => {
    fetchMock.mockResolvedValueOnce(
      errorResponse(400, { error: { message: 'invalid number' } }),
    )
    await expect(
      ycloudSendText({ apiKey: 'k', from: '1', to: '2', text: 't' }),
    ).rejects.toThrow(/invalid number/)
  })
})

describe('ycloudSendMedia', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(okResponse({ id: 'wamid.M' }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends an image with a caption', async () => {
    await ycloudSendMedia({
      apiKey: 'k',
      from: '1',
      to: '2',
      kind: 'image',
      link: 'https://x/i.jpg',
      caption: 'hi',
    })
    const body = sentBody(fetchMock)
    expect(body.type).toBe('image')
    expect(body.image).toEqual({ link: 'https://x/i.jpg', caption: 'hi' })
  })

  it('omits caption and filename for audio', async () => {
    await ycloudSendMedia({
      apiKey: 'k',
      from: '1',
      to: '2',
      kind: 'audio',
      link: 'https://x/a.ogg',
      caption: 'ignored',
      filename: 'ignored.ogg',
    })
    expect(sentBody(fetchMock).audio).toEqual({ link: 'https://x/a.ogg' })
  })

  it('includes filename only for documents', async () => {
    await ycloudSendMedia({
      apiKey: 'k',
      from: '1',
      to: '2',
      kind: 'document',
      link: 'https://x/d.pdf',
      filename: 'contract.pdf',
    })
    expect(sentBody(fetchMock).document).toEqual({
      link: 'https://x/d.pdf',
      filename: 'contract.pdf',
    })
  })

  it('throws when no link is given', async () => {
    await expect(
      ycloudSendMedia({
        apiKey: 'k',
        from: '1',
        to: '2',
        kind: 'image',
        link: '',
      }),
    ).rejects.toThrow(/requires a link/)
  })
})

describe('ycloudSendTemplate', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(okResponse({ id: 'wamid.T' }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends a template with name and default language', async () => {
    await ycloudSendTemplate({
      apiKey: 'k',
      from: '1',
      to: '2',
      templateName: 'welcome',
    })
    const body = sentBody(fetchMock)
    expect(body.type).toBe('template')
    expect(body.template).toEqual({ name: 'welcome', language: 'en' })
  })

  it('includes components when provided', async () => {
    await ycloudSendTemplate({
      apiKey: 'k',
      from: '1',
      to: '2',
      templateName: 'promo',
      language: 'es',
      components: [{ type: 'body', parameters: [] }],
    })
    const template = sentBody(fetchMock).template as Record<string, unknown>
    expect(template.language).toBe('es')
    expect(template.components).toEqual([{ type: 'body', parameters: [] }])
  })
})
