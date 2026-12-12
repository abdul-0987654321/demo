const OpenAI = require('openai');

const DEFAULT_MODEL = 'gpt-4o-mini';

const TONE_GUIDANCE = {
  Friendly: 'Warm, approachable, conversational, and engaging. Light, natural emoji usage.',
  Luxury: 'Refined, editorial, elevated, and aspirational. Minimal or tasteful emoji usage, polished phrasing.',
  Promotional: 'Action-oriented, clear value proposition, strong hook, and persuasive call to action.',
};

class OpenAIError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.name = 'OpenAIError';
    this.statusCode = statusCode;
  }
}

/**
 * Parses a JSON object out of the model response, tolerating markdown fences.
 * @param {string} rawText
 * @returns {{ caption: string, hashtags: string[] } | null}
 */
function tryParseCaptionJson(rawText) {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed.caption === 'string') {
      const hashtags = Array.isArray(parsed.hashtags)
        ? parsed.hashtags
            .map((tag) => String(tag).trim())
            .filter(Boolean)
            .map((tag) => (tag.startsWith('#') ? tag : `#${tag.replace(/\s+/g, '')}`))
        : [];
      return {
        caption: parsed.caption.trim(),
        hashtags,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Generates an Instagram/Facebook/TikTok caption + 8-12 relevant hashtags via ChatGPT (OpenAI API).
 * @param {{ topic: string, tone?: string, language?: string, platforms?: string[] }} params
 * @returns {Promise<{ caption: string, hashtags: string[], fullText: string, model: string }>}
 */
async function generateSocialCaption({
  topic,
  tone = 'Friendly',
  language = 'German',
  platforms = ['instagram', 'facebook', 'tiktok'],
}) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new OpenAIError(
      'OPENAI_API_KEY is not configured. Add it to your .env file.',
      400
    );
  }

  if (!topic || !topic.trim()) {
    throw new OpenAIError('Please enter a topic or notes first.', 400);
  }

  const normalizedTone = TONE_GUIDANCE[tone] ? tone : 'Friendly';
  const normalizedLang = language === 'English' ? 'English' : 'German';
  const targetPlatforms =
    Array.isArray(platforms) && platforms.length > 0
      ? platforms.join(', ')
      : 'Instagram, Facebook, and TikTok';

  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  const client = new OpenAI({ apiKey });

  const systemPrompt = [
    'You are an expert social media copywriter creating posts for Instagram, Facebook, and TikTok.',
    'Return ONLY valid JSON with exact keys: "caption" (string) and "hashtags" (array of 8 to 12 hashtag strings, each starting with #).',
    'Do not include any extra commentary outside the JSON.',
  ].join(' ');

  const userPrompt = [
    `Write a social media post for: ${targetPlatforms}.`,
    `Language: ${normalizedLang} (write the entire caption and most hashtags naturally in ${normalizedLang}).`,
    `Tone: ${normalizedTone} — ${TONE_GUIDANCE[normalizedTone]}`,
    `Topic / Notes:\n${topic.trim()}`,
    '',
    'Requirements:',
    '- Strong opening hook, scannable body paragraphs (use line breaks cleanly), and a natural call-to-action.',
    '- Keep the caption under 1,600 characters so it works well on both Instagram and Facebook.',
    '- Provide between 8 and 12 relevant, specific hashtags (no generic spam tags).',
    '- Output strictly valid JSON: {"caption": "...", "hashtags": ["#tag1", ...]}',
  ].join('\n');

  const completion = await client.chat.completions.create({
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.7,
    max_tokens: 900,
  });

  const rawText = completion.choices?.[0]?.message?.content?.trim() || '';
  if (!rawText) {
    throw new OpenAIError('ChatGPT returned an empty response.', 502);
  }

  const parsed = tryParseCaptionJson(rawText);
  if (parsed) {
    const hashtagsLine = parsed.hashtags.join(' ');
    const fullText = hashtagsLine
      ? `${parsed.caption}\n\n${hashtagsLine}`
      : parsed.caption;

    return {
      caption: parsed.caption,
      hashtags: parsed.hashtags,
      fullText,
      model: completion.model || model,
    };
  }

  return {
    caption: rawText,
    hashtags: [],
    fullText: rawText,
    model: completion.model || model,
  };
}

module.exports = {
  OpenAIError,
  generateSocialCaption,
};
