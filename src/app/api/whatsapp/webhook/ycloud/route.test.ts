import { describe, expect, it } from 'vitest'
import { parseYCloudContent, type YCloudMessageContent } from './route'

function msg(overrides: Partial<YCloudMessageContent>): YCloudMessageContent {
  return {
    id: 'evt_1',
    wamid: 'wamid.ABC',
    from: '+59171234567',
    to: '+59170000000',
    type: 'text',
    ...overrides,
  }
}

describe('parseYCloudContent', () => {
  it('extracts the body of a text message', () => {
    const result = parseYCloudContent(
      msg({ type: 'text', text: { body: 'Hola' } }),
    )
    expect(result).toEqual({
      contentType: 'text',
      contentText: 'Hola',
      mediaUrl: null,
    })
  })

  it('extracts link + caption for an image', () => {
    const result = parseYCloudContent(
      msg({
        type: 'image',
        image: { link: 'https://x/i.jpg', caption: 'mira esto' },
      }),
    )
    expect(result).toEqual({
      contentType: 'image',
      contentText: 'mira esto',
      mediaUrl: 'https://x/i.jpg',
    })
  })

  it('extracts a video with no caption', () => {
    const result = parseYCloudContent(
      msg({ type: 'video', video: { link: 'https://x/v.mp4' } }),
    )
    expect(result).toEqual({
      contentType: 'video',
      contentText: null,
      mediaUrl: 'https://x/v.mp4',
    })
  })

  it('extracts an audio message', () => {
    const result = parseYCloudContent(
      msg({ type: 'audio', audio: { link: 'https://x/a.ogg' } }),
    )
    expect(result).toEqual({
      contentType: 'audio',
      contentText: null,
      mediaUrl: 'https://x/a.ogg',
    })
  })

  it('extracts a document with filename ignored (only caption is content_text)', () => {
    const result = parseYCloudContent(
      msg({
        type: 'document',
        document: {
          link: 'https://x/d.pdf',
          filename: 'contract.pdf',
          caption: 'firma esto',
        },
      }),
    )
    expect(result).toEqual({
      contentType: 'document',
      contentText: 'firma esto',
      mediaUrl: 'https://x/d.pdf',
    })
  })

  it('falls back to text with no content for an unrecognised type', () => {
    const result = parseYCloudContent(msg({ type: 'unknown_type' as never }))
    expect(result).toEqual({
      contentType: 'text',
      contentText: null,
      mediaUrl: null,
    })
  })

  it('returns null text for a text message with no body', () => {
    const result = parseYCloudContent(msg({ type: 'text' }))
    expect(result.contentText).toBeNull()
  })
})
