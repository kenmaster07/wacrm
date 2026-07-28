import { generateOpenAiCompatible, type ProviderArgs } from './shared'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

/** Groq's API is OpenAI-Chat-Completions-compatible — same wire
 *  format, different host. See shared.ts for the actual call. */
export async function generateGroq(args: ProviderArgs): Promise<string> {
  return generateOpenAiCompatible(args, { url: GROQ_URL, providerLabel: 'Groq' })
}
