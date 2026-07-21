import type { AiConfig } from './types';
import { AiError } from './types';
import { aiRequestTimeoutMs } from './defaults';
import { providerHttpError, toNetworkError } from './providers/shared';

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

export interface PaymentProofResult {
  isPaymentProof: boolean;
  confidence: number;
  amount: number | null;
  currency: string | null;
  paidAt: string | null;
  reference: string | null;
  payerName: string | null;
  bankName: string | null;
  summary: string;
}

interface OpenAiVisionResponse {
  choices?: { message?: { content?: string } }[];
}

export async function analyzePaymentProofImage({
  config,
  image,
  mimeType,
}: {
  config: AiConfig;
  image: Buffer;
  mimeType: string;
}): Promise<PaymentProofResult | null> {
  if (config.provider !== 'openai') return null;
  if (!mimeType.startsWith('image/')) return null;

  const dataUrl = `data:${mimeType};base64,${image.toString('base64')}`;
  let res: Response;
  try {
    res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'system',
            content:
              'Extract payment receipt data. Return strict JSON only. If the image is not a payment receipt, set isPaymentProof=false.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  'Analyze this WhatsApp image as a possible payment receipt. Return JSON with: isPaymentProof boolean, confidence number 0-1, amount number|null, currency string|null, paidAt ISO date string|null, reference string|null, payerName string|null, bankName string|null, summary string.',
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: 500,
      }),
      signal: AbortSignal.timeout(aiRequestTimeoutMs()),
    });
  } catch (err) {
    throw toNetworkError(err);
  }

  if (!res.ok) throw await providerHttpError('OpenAI', res);

  const body = (await res.json().catch(() => null)) as OpenAiVisionResponse | null;
  const text = body?.choices?.[0]?.message?.content;
  if (!text) {
    throw new AiError('OpenAI returned an empty payment analysis.', {
      code: 'empty_response',
    });
  }

  const parsed = JSON.parse(text) as Record<string, unknown>;
  return {
    isPaymentProof: parsed.isPaymentProof === true,
    confidence: clampConfidence(parsed.confidence),
    amount: typeof parsed.amount === 'number' ? parsed.amount : null,
    currency: typeof parsed.currency === 'string' ? parsed.currency : null,
    paidAt: typeof parsed.paidAt === 'string' ? parsed.paidAt : null,
    reference: typeof parsed.reference === 'string' ? parsed.reference : null,
    payerName: typeof parsed.payerName === 'string' ? parsed.payerName : null,
    bankName: typeof parsed.bankName === 'string' ? parsed.bankName : null,
    summary:
      typeof parsed.summary === 'string'
        ? parsed.summary.slice(0, 500)
        : 'Payment receipt analysis completed.',
  };
}

function clampConfidence(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
