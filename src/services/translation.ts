import type { AppLanguage } from '@/i18n/driverStrings';
import { supabase } from '@/services/supabase';

const translationCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string>>();

export async function translateMessageText(
  text: string,
  targetLanguage: AppLanguage
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const cacheKey = `${targetLanguage}:${trimmed}`;
  const cached = translationCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const existing = inflightRequests.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('translate-message', {
        body: { text: trimmed, targetLanguage },
      });
      if (error) {
        return text;
      }
      const res = data as { translatedText?: string } | null;
      const result = res?.translatedText?.trim() || text;
      translationCache.set(cacheKey, result);
      return result;
    } catch {
      return text;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, promise);
  return promise;
}
