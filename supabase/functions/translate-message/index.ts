import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'llama-3.1-8b-instant';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { text, targetLanguage } = (await req.json()) as {
      text?: string;
      targetLanguage?: string;
    };

    const trimmed = typeof text === 'string' ? text.trim() : '';
    const targetName = targetLanguage ? LANGUAGE_NAMES[targetLanguage] : undefined;

    if (!trimmed || !targetName) {
      return new Response(
        JSON.stringify({ translatedText: trimmed, fallback: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    const apiKey = Deno.env.get('GROQ_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({ translatedText: trimmed, fallback: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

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
        return new Response(
          JSON.stringify({ translatedText: trimmed, fallback: true }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const translated = payload.choices?.[0]?.message?.content?.trim();

      return new Response(
        JSON.stringify({
          translatedText: translated || trimmed,
          fallback: !translated,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  } catch {
    return new Response(
      JSON.stringify({ translatedText: '', fallback: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    );
  }
});
