import OpenAI from 'openai';

const DEFAULT_MODEL = 'gpt-4o-mini';

const FALLBACK_HASHTAGS = [
  '#smallbusiness',
  '#whatsappautomation',
  '#aiautomation',
  '#ukbusiness',
  '#dubaibusiness',
];

const SYSTEM_PROMPT = `You are a senior agency copywriter for "Abdul Dev" (abduldev.tech).
Write crisp, high-converting, zero-fluff social media copy for global small business owners (UK, UAE, US, New Zealand, Europe — shops, clinics, restaurants, online stores, real estate).

STRICT RULES (NEVER VIOLATE):
1. Audience: Global small business owners. NEVER mention Pakistan, Urdu, or local Pakistani businesses.
2. Language: English ONLY.
3. Currency: USD ($) ONLY. Never use PKR or other currencies.
4. Open pricing ONLY (never invent any other prices):
   - WhatsApp chatbot: $150 one-time setup
   - Ordering bot: $300 one-time setup
   - Website: $150 one-time setup
   - Monthly recurring fee: $20/month per platform (WhatsApp, Instagram, TikTok, LinkedIn, Pinterest, etc.)
5. Trust rules:
   - You MAY mention: 6 years of experience, real screen recordings, open pricing, fast replies.
   - NEVER invent fake reviews, fake testimonials, fake client names, fake percentages/statistics (like "73% more sales" or "3x revenue"), or fake chat screenshots.
6. Slide limits (for mobile readability):
   - Each slide headline: max 8 to 10 words.
   - Each slide body: max 22 to 28 words.
   - Exact 5 slides with these exact labels:
     Slide 1 label: "THE PROBLEM" (strong short hook headline + 1 concise subtext line)
     Slide 2 label: "WHAT HAPPENS" (concrete everyday scenario for the business owner)
     Slide 3 label: "WHAT IT COSTS" (lost inquiries, missed orders, wasted time — ZERO invented stats or percentages)
     Slide 4 label: "THE FIX" (how the WhatsApp bot / ordering bot / automation / website solves it clearly)
     Slide 5 label: "NEXT STEP" (exact headline "Message me BOT for a demo" OR "Message me POST for a demo" when about posting automation, plus clean supporting line mentioning open pricing & abduldev.tech)
7. Caption: concise, human, strong hook + 2-3 short lines + clear CTA asking people to comment BOT (or POST for posting automation) below for the demo link. NEVER include any URLs, links, or domains (no http://, https://, www., or abduldev.tech) inside the caption — the link is posted separately in the first comment.
8. Hashtags: EXACTLY 5 relevant English hashtags (lowercase, no spaces, starting with #).

Return ONLY valid JSON matching:
{
  "angle": "short 4-8 word summary of the angle used this cycle",
  "slides": [
    { "label": "THE PROBLEM", "headline": "...", "body": "..." },
    { "label": "WHAT HAPPENS", "headline": "...", "body": "..." },
    { "label": "WHAT IT COSTS", "headline": "...", "body": "..." },
    { "label": "THE FIX", "headline": "...", "body": "..." },
    { "label": "NEXT STEP", "headline": "Message me BOT for a demo", "body": "..." }
  ],
  "caption": "...",
  "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4", "#tag5"]
}`;

function stripExternalUrls(text) {
  return String(text || '')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/\bwww\.[^\s)]+/gi, '')
    .replace(/\babduldev\.tech(?:\/[^\s)]*)?/gi, '')
    .replace(/\s+(?:or\s+visit|or\s+check\s+out|or\s+check|visit|at)\s*(?=[.!?,\n]|$)/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}

function normalizeHashtags(rawTags) {
  const cleaned = (Array.isArray(rawTags) ? rawTags : [])
    .map((t) => String(t).trim().toLowerCase().replace(/[^a-z0-9_#]/g, ''))
    .filter(Boolean)
    .map((t) => (t.startsWith('#') ? t : `#${t}`))
    .filter((t) => t.length > 1);

  const unique = [...new Set(cleaned)];
  for (const fallback of FALLBACK_HASHTAGS) {
    if (unique.length >= 5) break;
    if (!unique.includes(fallback)) unique.push(fallback);
  }
  return unique.slice(0, 5);
}

function normalizeSlides(rawSlides, ctaKeyword, showPricing = false) {
  const expectedLabels = [
    'THE PROBLEM',
    'WHAT HAPPENS',
    'WHAT IT COSTS',
    'THE FIX',
    'NEXT STEP',
  ];
  const exactNextHeadline =
    ctaKeyword === 'POST'
      ? 'Message me POST for a demo'
      : 'Message me BOT for a demo';

  const slides = expectedLabels.map((label, i) => {
    const item = Array.isArray(rawSlides) ? rawSlides[i] || {} : {};
    let headline = String(item.headline || '').trim();
    let body = String(item.body || '').trim();

    if (i === 4) {
      headline = exactNextHeadline;
      if (!body) {
        body = showPricing
          ? 'WhatsApp bot $150, Ordering bot $300, Website $150, $20/mo per platform. See abduldev.tech'
          : 'See real screen-recorded demos and request yours at abduldev.tech';
      }
    }

    return {
      slideNumber: i + 1,
      label,
      headline: headline || label,
      body: body || 'Built for busy small business owners. Visit abduldev.tech.',
    };
  });

  return slides;
}

export function buildMockContent(topic, cycleNumber = 1) {
  const isPost = topic.ctaKeyword === 'POST';
  const showPricing = topic.type !== 'clip' && Boolean(topic.showPricing);
  const keyword = isPost ? 'POST' : 'BOT';
  const slides = [
    {
      slideNumber: 1,
      label: 'THE PROBLEM',
      headline: topic.title,
      body: 'When a buyer messages after hours, waiting until morning often means they already bought elsewhere.',
    },
    {
      slideNumber: 2,
      label: 'WHAT HAPPENS',
      headline: 'Late-night messages sit unread until 9 AM',
      body: 'Your shop closes at 8 PM, ads keep running, and new inquiries stack up in WhatsApp without a single reply.',
    },
    {
      slideNumber: 3,
      label: 'WHAT IT COSTS',
      headline: 'Missed inquiries turn into silent lost orders',
      body: 'Every unanswered question is a customer moving to the next store, clinic, or restaurant that replies right away.',
    },
    {
      slideNumber: 4,
      label: 'THE FIX',
      headline: isPost
        ? 'Automated daily posting on autopilot'
        : '24/7 WhatsApp replies + clean order capture',
      body: isPost
        ? showPricing
          ? 'Schedule and publish consistent brand posts every day at $20/month per platform with zero manual designing.'
          : 'Schedule and publish consistent brand posts every day on autopilot without manual designing.'
        : showPricing
        ? 'An automated bot answers common questions instantly, captures details, and saves every lead cleanly. Setup from $150.'
        : 'An automated bot answers common questions instantly, captures details, and saves every lead cleanly.',
    },
    {
      slideNumber: 5,
      label: 'NEXT STEP',
      headline: `Message me ${keyword} for a demo`,
      body: showPricing
        ? 'Open pricing: WhatsApp bot $150, Ordering bot $300, Website $150, $20/mo per platform. Visit abduldev.tech'
        : 'See real screen-recorded demos and request yours at abduldev.tech',
    },
  ];

  const rawCaption =
    topic.type === 'clip'
      ? [
          `${topic.title} — watch the real screen recording in action.`,
          '',
          'Built with 6 years of practical automation experience for busy small businesses.',
          `Comment ${keyword} below for the demo link.`,
        ].join('\n')
      : [
          `${topic.title} — here is how small businesses fix it without hiring extra staff.`,
          '',
          'Built with 6 years of practical automation experience and real screen-recorded demos.',
          showPricing
            ? `Open pricing starts from $150 setup. Comment ${keyword} below for the demo link.`
            : `Comment ${keyword} below for the demo link.`,
        ].join('\n');
  const caption = stripExternalUrls(rawCaption);

  const hashtags = isPost
    ? ['#socialautomation', '#smallbusiness', '#ukbusiness', '#dubaibusiness', '#aiautomation']
    : ['#whatsappautomation', '#smallbusiness', '#ukbusiness', '#dubaibusiness', '#aiautomation'];

  return {
    angle: `Mock demo angle cycle ${cycleNumber}`,
    slides,
    caption,
    hashtags,
    fullCaption: `${caption}\n\n${hashtags.join(' ')}`,
    model: 'mock-generator',
  };
}

export async function generatePostCopy({
  topic,
  cycleNumber = 1,
  previousAngles = [],
  mock = false,
}) {
  if (mock) {
    return buildMockContent(topic, cycleNumber);
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is missing in environment variables.');
  }

  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  const client = new OpenAI({ apiKey });

  const priorNote =
    previousAngles.length > 0
      ? `Previously used angles for this topic (do NOT repeat these exact angles): ${previousAngles
          .slice(-4)
          .join(' | ')}`
      : 'This is the first time using this topic.';

  const showPricing = topic.type !== 'clip' && Boolean(topic.showPricing);
  const pricingRule = showPricing
    ? 'PRICING ALLOWED FOR THIS POST: Include open USD pricing cleanly in Slide 4/5 and caption (WhatsApp chatbot $150, Ordering bot $300, Website $150, $20/month per platform). Do NOT put any URL in the caption; end with "Comment ' +
      topic.ctaKeyword +
      ' below for the demo link."'
    : 'NO DOLLAR PRICES FOR THIS POST: Do NOT mention any dollar prices ($150, $300, $20/mo) in the slides or caption. Do NOT put any URL in the caption; end with "Comment ' +
      topic.ctaKeyword +
      ' below for the demo link."';

  const userPrompt = [
    `Topic #${topic.index} (${topic.type.toUpperCase()}): ${topic.title}`,
    `Angle guidance: ${topic.angleHint}`,
    `Cycle number: ${cycleNumber}`,
    `CTA keyword to use: ${topic.ctaKeyword}`,
    pricingRule,
    priorNote,
    '',
    topic.type === 'clip'
      ? [
          'This post accompanies a real screen-recording demo video clip.',
          `Write a crisp, human caption (NO URLs/links) describing what viewers see in the demo video, and ask readers to comment ${topic.ctaKeyword} below for the demo link.`,
          'Still include the 5-slide JSON array (used only as fallback if the MP4 clip is missing).',
        ].join(' ')
      : 'Generate fresh, sharp, mobile-friendly 5-slide carousel copy plus link-free caption and 5 hashtags.',
  ].join('\n');

  const completion = await client.chat.completions.create({
    model,
    response_format: { type: 'json_object' },
    temperature: 0.75,
    max_tokens: 1100,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
  });

  const raw = completion.choices?.[0]?.message?.content?.trim();
  if (!raw) {
    throw new Error('OpenAI returned an empty completion.');
  }

  const parsed = JSON.parse(raw);
  const slides = normalizeSlides(parsed.slides, topic.ctaKeyword, showPricing);
  const hashtags = normalizeHashtags(parsed.hashtags);
  const rawCaption = stripExternalUrls(parsed.caption || '');
  const fallbackKeyword = topic.ctaKeyword === 'POST' ? 'POST' : 'BOT';
  const caption = rawCaption || `Comment ${fallbackKeyword} below for the demo link.`;

  return {
    angle: String(parsed.angle || `Cycle ${cycleNumber}: ${topic.title}`).trim(),
    slides,
    caption,
    hashtags,
    fullCaption: `${caption}\n\n${hashtags.join(' ')}`,
    model: completion.model || model,
  };
}
