import type { AiConfig } from './types';
import { AiError } from './types';
import { aiRequestTimeoutMs } from './defaults';
import { providerHttpError, toNetworkError } from './providers/shared';

const OPENAI_TRANSCRIPTIONS_URL = 'https://api.openai.com/v1/audio/transcriptions';

interface OpenAiTranscriptionResponse {
  text?: string;
}

export async function transcribeAudio({
  config,
  audio,
  mimeType,
  filename = 'audio.ogg',
}: {
  config: AiConfig;
  audio: Buffer;
  mimeType: string;
  filename?: string;
}): Promise<string | null> {
  if (config.provider !== 'openai') return null;

  const form = new FormData();
  form.set('model', 'whisper-1');
  form.set('response_format', 'json');
  form.set(
    'file',
    new Blob([new Uint8Array(audio)], {
      type: mimeType || 'application/octet-stream',
    }),
    filename,
  );

  let res: Response;
  try {
    res = await fetch(OPENAI_TRANSCRIPTIONS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(aiRequestTimeoutMs()),
    });
  } catch (err) {
    throw toNetworkError(err);
  }

  if (!res.ok) throw await providerHttpError('OpenAI transcription', res);

  const body = (await res.json().catch(() => null)) as
    | OpenAiTranscriptionResponse
    | null;
  const text = body?.text?.trim();
  if (!text) {
    throw new AiError('OpenAI returned an empty transcription.', {
      code: 'empty_response',
    });
  }
  return text;
}
