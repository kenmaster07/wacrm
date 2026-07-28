import { generateOpenAiCompatible, type ProviderArgs } from './shared'

const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions'

/** DeepSeek's API is OpenAI-Chat-Completions-compatible — same wire
 *  format, different host. See shared.ts for the actual call. */
export async function generateDeepSeek(args: ProviderArgs): Promise<string> {
  return generateOpenAiCompatible(args, { url: DEEPSEEK_URL, providerLabel: 'DeepSeek' })
}
