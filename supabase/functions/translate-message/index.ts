import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-20b';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type TranslationErrorCode =
  | 'INVALID_INPUT'
  | 'MISSING_KEY'
  | 'GROQ_HTTP_400'
  | 'GROQ_HTTP_401'
  | 'GROQ_HTTP_429'
  | 'GROQ_HTTP_5XX'
  | 'GROQ_HTTP_OTHER'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE';

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    status,
  });
}

function mapGroqStatusToCode(status: number): TranslationErrorCode {
  if (status === 400) return 'GROQ_HTTP_400';
  if (status === 401 || status === 403) return 'GROQ_HTTP_401';
  if (status === 429) return 'GROQ_HTTP_429';
  if (status >= 500) return 'GROQ_HTTP_5XX';
  return 'GROQ_HTTP_OTHER';
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const reqBody = (await req.json()) as {
      text?: string;
      targetLanguage?: string;
      mode?: string;
    };

    const apiKey = Deno.env.get('GROQ_API_KEY')?.trim();
    if (!apiKey) {
      return jsonResponse({
        translatedText: '',
        fallback: true,
        errorCode: 'MISSING_KEY' satisfies TranslationErrorCode,
        errorMessage: 'GROQ_API_KEY is not configured in Edge Function secrets.',
      });
    }

    const { text, targetLanguage } = reqBody;

    const trimmed = typeof text === 'string' ? text.trim() : '';
    const targetName = targetLanguage ? LANGUAGE_NAMES[targetLanguage] : undefined;

    if (!trimmed || !targetName) {
      return jsonResponse({
        translatedText: '',
        fallback: true,
        errorCode: 'INVALID_INPUT' satisfies TranslationErrorCode,
        errorMessage: 'Valid text and targetLanguage (en, hi, mr) are required.',
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(GROQ_API_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: 0.1,
          max_tokens: 256,
          messages: [
            {
              role: 'system',
              content: `You are a medical emergency dispatch translator. Translate the user's message into ${targetName}. If the message is already in ${targetName}, return it unchanged. Output ONLY the translated text with no quotes or extra commentary.`,
            },
            {
              role: 'user',
              content: trimmed,
            },
          ],
        }),
      });

      if (!response.ok) {
        const errorCode = mapGroqStatusToCode(response.status);
        return jsonResponse({
          translatedText: '',
          fallback: true,
          errorCode,
          errorMessage: `Groq API returned HTTP ${response.status}.`,
        });
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const translated = payload.choices?.[0]?.message?.content?.trim();

      if (!translated) {
        return jsonResponse({
          translatedText: '',
          fallback: true,
          errorCode: 'INVALID_RESPONSE' satisfies TranslationErrorCode,
          errorMessage: 'Groq API returned an empty translation.',
        });
      }

      return jsonResponse({
        translatedText: translated,
        fallback: false,
      });
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      return jsonResponse({
        translatedText: '',
        fallback: true,
        errorCode: (isTimeout ? 'TIMEOUT' : 'INVALID_RESPONSE') satisfies TranslationErrorCode,
        errorMessage: isTimeout
          ? 'Translation request timed out.'
          : 'Unable to parse translation response.',
      });
    } finally {
      clearTimeout(timeoutId);
    }
  } catch {
    return jsonResponse({
      translatedText: '',
      fallback: true,
      errorCode: 'INVALID_INPUT' satisfies TranslationErrorCode,
      errorMessage: 'Invalid JSON request payload.',
    });
  }
});
