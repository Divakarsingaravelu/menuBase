import { DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity';
import { env } from './env.js';

export type EnhancerTone = 'crisp' | 'appetizing' | 'chef_special';
export type TargetLanguage = 'en' | 'hi' | 'mr' | 'ta' | 'kn';

export const SUPPORTED_LANGUAGES: Record<TargetLanguage, string> = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  mr: 'Marathi (मराठी)',
  ta: 'Tamil (தமிழ்)',
  kn: 'Kannada (ಕನ್ನಡ)',
};

export interface EnhanceRequest {
  name: string;
  category: string;
  currentDescription?: string;
  tone?: EnhancerTone;
  variant?: number;
  targetLanguage?: TargetLanguage;
}

export interface EnhanceResponse {
  suggestion: string;
  tone: EnhancerTone;
  variant: number;
  targetLanguage: TargetLanguage;
  provider: 'azure_openai' | 'azure_translator' | 'azure_openai_and_translator' | 'local';
  simulated: boolean;
  note: string;
}

function cleanBase(text?: string): string {
  if (!text) return '';
  return text.trim().replace(/\s+/g, ' ').replace(/\.+$/, '');
}

function getAzureCredential() {
  return env.NODE_ENV === 'development'
    ? new DefaultAzureCredential()
    : env.AZURE_CLIENT_ID
      ? new ManagedIdentityCredential(env.AZURE_CLIENT_ID)
      : new ManagedIdentityCredential();
}

/**
 * Local curated culinary phrasing engine used when Azure OpenAI is not configured.
 */
export function generateEnhancedDescription(input: EnhanceRequest): EnhanceResponse {
  const name = input.name.trim() || 'House Special';
  const category = input.category.trim().toLowerCase();
  const base = cleanBase(input.currentDescription);
  const tone: EnhancerTone = input.tone ?? 'appetizing';
  const variant = Number.isFinite(input.variant) ? Math.abs(Math.floor(input.variant!)) : 0;
  const targetLanguage: TargetLanguage = input.targetLanguage ?? 'en';

  const baseNote = base ? ` Built around ${base.charAt(0).toLowerCase()}${base.slice(1)}.` : '';

  const categoryPhrases: Record<string, string[]> = {
    bowls: [
      'layered warm over fragrant grains with bright house pickles and charred garnish',
      'assembled to order so sauces stay glossy and textures hold up on delivery',
      'balanced with slow-simmered protein, crisp slaw, and toasted aromatics',
    ],
    burgers: [
      'seared for lacy caramelized edges, tucked inside a butter-toasted brioche bun',
      'stacked hot with melted cheese, sharp house pickles, and signature pass sauce',
      'griddled fresh on the line and wrapped vented so the bun arrives soft, never soggy',
    ],
    mains: [
      'finished with warm house spices, fresh herbs, and a slow-reduced sauce',
      'prepared to order in small batches for deep flavor and clean delivery plating',
      'rich, comforting, and portioned generously for a satisfying weeknight meal',
    ],
    starters: [
      'served crisp and golden with a bright house-made dipping chutney on the side',
      'boldly seasoned bite-sized plates built for sharing right out of the bag',
      'flash-cooked to lock in crunch and finished with citrus and flaky salt',
    ],
    sides: [
      'the kitchen favorite built to pair with any bowl, main, or burger combo',
      'tossed fresh to order with herbs, roasted garlic, and balanced seasoning',
      'crispy edges, tender center, packed separately to stay at peak texture',
    ],
    drinks: [
      'chilled crisp and bottled sealed to arrive ice-cold alongside your meal',
      'bright, refreshing, and gently sweetened with real kitchen infusions',
      'house-crafted cooler designed to cut through rich spices and grilled heat',
    ],
    desserts: [
      'baked in small batches for a tender crumb and balanced, not-too-sweet finish',
      'rich, velvety, and portioned for one indulgent bite or an easy share',
      'chilled clean and packed secure so every layer arrives intact',
    ],
  };

  const phrases = categoryPhrases[category] ?? categoryPhrases.mains;
  const pick = phrases[variant % phrases.length];

  const templates: Record<EnhancerTone, string[]> = {
    crisp: [
      `${name} — ${pick}.${baseNote}`,
      `Made to order: ${name}, ${pick}. Packed fresh for delivery.`,
      `${name}: clean flavors, balanced heat, and ${pick}.`,
    ],
    appetizing: [
      `Our ${name} is ${pick}. Crafted fresh on the pass so every bite hits warm, bold, and unforgettable.${baseNote}`,
      `Craving something unmistakable? ${name} comes ${pick}, sealed hot and ready straight from the bag.${baseNote}`,
      `A crowd favorite from our kitchen: ${name}, ${pick} — generous, vibrant, and built to travel well.${baseNote}`,
    ],
    chef_special: [
      `Kitchen Reserve — ${name}. Slowly built with layered technique and ${pick}, finished moments before dispatch.${baseNote}`,
      `From the chef's pass: ${name} balances aroma, texture, and warmth — ${pick}. Limited daily prep.${baseNote}`,
      `Signature plate: ${name}. Carefully composed and ${pick}, showcasing our kitchen's house seasoning profile.${baseNote}`,
    ],
  };

  const pool = templates[tone];
  const suggestion = pool[(variant + name.length) % pool.length].replace(/\s+/g, ' ').trim();

  const langNote =
    targetLanguage !== 'en'
      ? ` Configure AZURE_TRANSLATOR_KEY or AZURE_TRANSLATOR_ENDPOINT to auto-translate into ${SUPPORTED_LANGUAGES[targetLanguage]}.`
      : '';

  return {
    suggestion,
    tone,
    variant,
    targetLanguage,
    provider: 'local',
    simulated: true,
    note: `Generated locally by MenuBase’s copy engine (no external AI API connected).${langNote}`,
  };
}

async function generateViaAzureOpenAI(input: EnhanceRequest): Promise<string | null> {
  const endpoint = env.AZURE_OPENAI_ENDPOINT.trim().replace(/\/+$/, '');
  const deployment = env.AZURE_OPENAI_DEPLOYMENT.trim();
  if (!endpoint || !deployment) return null;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.AZURE_OPENAI_KEY.trim()) {
    headers['api-key'] = env.AZURE_OPENAI_KEY.trim();
  } else {
    const token = await getAzureCredential().getToken('https://cognitiveservices.azure.com/.default');
    headers.Authorization = `Bearer ${token.token}`;
  }

  const toneInstruction =
    input.tone === 'crisp'
      ? 'Keep it concise (under 20 words), punchy, and scannable for delivery apps.'
      : input.tone === 'chef_special'
        ? 'Write in an elevated chef-reserve voice (20-35 words), highlighting technique and aroma.'
        : 'Write warmly and appetizingly (20-32 words) for Swiggy/Zomato/Uber Eats menus.';

  const res = await fetch(
    `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=2024-10-21`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        temperature: 0.75,
        max_tokens: 120,
        messages: [
          {
            role: 'system',
            content:
              'You write appetizing, honest delivery-app menu descriptions. Return only the final description text with no quotes or preamble.',
          },
          {
            role: 'user',
            content: `Dish: ${input.name}\nCategory: ${input.category}\nCurrent description: ${input.currentDescription || 'none'}\nTone: ${toneInstruction}\nVariation seed: ${input.variant ?? 0}`,
          },
        ],
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Azure OpenAI request failed (${res.status}).`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  return content || null;
}

/**
 * Translates menu description using Azure AI Translator GA api-version=2026-06-06
 * (matching path, headers, and body contract per azure-ai reference).
 */
async function translateViaAzureTranslator(
  text: string,
  targetLanguage: TargetLanguage
): Promise<string | null> {
  if (targetLanguage === 'en') return text;

  const customEndpoint = env.AZURE_TRANSLATOR_ENDPOINT.trim().replace(/\/+$/, '');
  const key = env.AZURE_TRANSLATOR_KEY.trim();
  const region = env.AZURE_TRANSLATOR_REGION.trim();
  if (!key && !customEndpoint) return null;

  const url = customEndpoint
    ? `${customEndpoint}/translator/text/translate?api-version=2026-06-06`
    : 'https://api.cognitive.microsofttranslator.com/translate?api-version=2026-06-06';

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) {
    headers['Ocp-Apim-Subscription-Key'] = key;
    if (region) {
      headers['Ocp-Apim-Subscription-Region'] = region;
    }
  } else {
    const token = await getAzureCredential().getToken('https://cognitiveservices.azure.com/.default');
    headers.Authorization = `Bearer ${token.token}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      inputs: [
        {
          text,
          targets: [{ language: targetLanguage }],
        },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Azure Translator request failed (${res.status}).`);
  }

  const data = (await res.json()) as {
    value?: Array<{ translations?: Array<{ text?: string }> }>;
  };
  const translated = data.value?.[0]?.translations?.[0]?.text?.trim();
  return translated || null;
}

export async function enhanceAndTranslateDescription(
  input: EnhanceRequest
): Promise<EnhanceResponse> {
  const tone: EnhancerTone = input.tone ?? 'appetizing';
  const variant = Number.isFinite(input.variant) ? Math.abs(Math.floor(input.variant!)) : 0;
  const targetLanguage: TargetLanguage = input.targetLanguage ?? 'en';

  const localResult = generateEnhancedDescription(input);
  let text = localResult.suggestion;
  let usedOpenAI = false;
  let usedTranslator = false;
  const notes: string[] = [];

  if (env.AZURE_OPENAI_ENDPOINT.trim() && env.AZURE_OPENAI_DEPLOYMENT.trim()) {
    try {
      const generated = await generateViaAzureOpenAI(input);
      if (generated) {
        text = generated;
        usedOpenAI = true;
      }
    } catch (err) {
      notes.push(
        err instanceof Error
          ? `${err.message} Fell back to local copy engine.`
          : 'Azure OpenAI unavailable; fell back to local copy engine.'
      );
    }
  }

  if (
    targetLanguage !== 'en' &&
    (env.AZURE_TRANSLATOR_KEY.trim() || env.AZURE_TRANSLATOR_ENDPOINT.trim())
  ) {
    try {
      const translated = await translateViaAzureTranslator(text, targetLanguage);
      if (translated) {
        text = translated;
        usedTranslator = true;
      }
    } catch (err) {
      notes.push(
        err instanceof Error
          ? `${err.message} Showing English text instead.`
          : 'Azure Translator unavailable; showing English text.'
      );
    }
  }

  let provider: EnhanceResponse['provider'] = 'local';
  if (usedOpenAI && usedTranslator) provider = 'azure_openai_and_translator';
  else if (usedOpenAI) provider = 'azure_openai';
  else if (usedTranslator) provider = 'azure_translator';

  return {
    suggestion: text,
    tone,
    variant,
    targetLanguage,
    provider,
    simulated: !usedOpenAI && !usedTranslator,
    note:
      notes.length > 0
        ? notes.join(' ')
        : provider === 'azure_openai_and_translator'
          ? `Generated with Azure OpenAI and translated to ${SUPPORTED_LANGUAGES[targetLanguage]} via Azure Translator (2026-06-06).`
          : provider === 'azure_openai'
            ? 'Generated with Azure OpenAI.'
            : provider === 'azure_translator'
              ? `Local copy translated to ${SUPPORTED_LANGUAGES[targetLanguage]} via Azure Translator (2026-06-06).`
              : localResult.note,
  };
}
