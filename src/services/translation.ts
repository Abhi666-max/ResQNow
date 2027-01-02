import type { AppLanguage } from '@/i18n/driverStrings';
import { supabase } from '@/services/supabase';

export interface TranslationResult {
  translatedText: string | null;
  fallback: boolean;
  errorCode?: string;
}

const translationCache = new Map<string, TranslationResult>();
const inflightRequests = new Map<string, Promise<TranslationResult>>();

export async function translateMessageText(
  text: string,
  targetLanguage: AppLanguage
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) return { translatedText: null, fallback: true };

  const cacheKey = `${targetLanguage}:${trimmed}`;
  const cached = translationCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const existing = inflightRequests.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<TranslationResult> => {
    try {
      const { data, error } = await supabase.functions.invoke('translate-message', {
        body: { text: trimmed, targetLanguage },
      });
      if (error) {
        return { translatedText: null, fallback: true };
      }
      const res = data as {
        translatedText?: string;
        fallback?: boolean;
        errorCode?: string;
      } | null;
      const translated = res?.translatedText?.trim() ?? '';
      if (res?.fallback || !translated || translated === trimmed) {
        return {
          translatedText: null,
          fallback: true,
          errorCode: res?.errorCode,
        };
      }
      const result: TranslationResult = { translatedText: translated, fallback: false };
      translationCache.set(cacheKey, result);
      return result;
    } catch {
      return { translatedText: null, fallback: true };
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, promise);
  return promise;
}
