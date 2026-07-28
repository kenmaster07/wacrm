import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { validateAiCredentials } from '@/lib/ai/validate'
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults'
import { AiError } from '@/lib/ai/types'
import type { FlowAiProvider } from '@/lib/ai/flow-types'

/**
 * POST /api/flows/[id]/ai-config/validate-key  (admin+)
 *
 * "Key válida" live-check on the Motor IA tab — one tiny generation
 * call against the pasted key, server-side (never client-to-provider
 * directly, so the key never touches the browser's network tab in
 * plaintext past this one request). Does not persist anything; saving
 * the pool happens via the main ai-config PUT.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole('admin')
    await context.params // ownership isn't load-bearing for a stateless check

    const body = (await request.json().catch(() => null)) as
      | { provider?: FlowAiProvider; api_key?: string; model?: string }
      | null
    const rawProvider = body?.provider
    const apiKey = body?.api_key?.trim()
    if (!rawProvider || !apiKey) {
      return NextResponse.json({ error: 'provider and api_key are required' }, { status: 400 })
    }
    if (rawProvider === 'auto') {
      return NextResponse.json({ error: "'auto' has no key of its own to validate" }, { status: 400 })
    }
    const provider = rawProvider

    try {
      await validateAiCredentials({
        provider,
        model: body?.model || AI_PROVIDER_DEFAULT_MODEL[provider],
        apiKey,
        systemPrompt: null,
        isActive: true,
        autoReplyEnabled: false,
        autoReplyMaxPerConversation: 1,
        embeddingsApiKey: null,
      })
      return NextResponse.json({ valid: true })
    } catch (err) {
      const message = err instanceof AiError ? err.message : 'Validation failed'
      return NextResponse.json({ valid: false, error: message })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
