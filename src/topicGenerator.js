import OpenAI from 'openai';
import { TOPICS as BASE_TOPICS } from './topics.js';

const DEFAULT_MODEL = 'gpt-4o-mini';

const MONTHLY_THEMES = [
  {
    key: 'industries',
    name: 'High-Paying New Industries',
    description:
      'Focus on high-value local/global niches: dental clinics, beauty salons & spas, gyms & personal trainers, car detailing & dealerships, travel agencies, bakeries & cafes, home cleaning & plumbing services, and coaching centers.',
    fallbackTopics: [
      { title: 'WhatsApp booking bot for dental clinics', ctaKeyword: 'BOT', showPricing: false },
      { title: 'No more missed salon & spa appointments', ctaKeyword: 'BOT', showPricing: false },
      { title: 'How gyms convert trial leads automatically', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Car detailing bookings without back-and-forth calls', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Travel agency quote intake on WhatsApp', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Custom cake & bakery orders taken 24/7', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Home cleaning quotes in under 60 seconds', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Plumbing & HVAC emergency lead capture', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Coaching centers: answer parent FAQs automatically', ctaKeyword: 'BOT', showPricing: false },
      { title: 'WhatsApp chatbot setup for service businesses', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Why car dealerships lose weekend test-drive leads', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Consistent social posts for busy clinic owners', ctaKeyword: 'POST', showPricing: false },
      { title: 'A clean website that sends buyers straight to WhatsApp', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Auto-confirming salon slots and reminders', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Personal trainers: turn DM questions into consultations', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Cafes & bakeries: pre-orders on autopilot', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Stop writing social captions between client jobs', ctaKeyword: 'POST', showPricing: false },
      { title: 'One dashboard for every inquiry across your business', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Ordering bot for multi-item local businesses', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Auto-replies for holiday & weekend hours', ctaKeyword: 'BOT', showPricing: false },
      { title: 'How travel agents save hours quoting packages', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Dental reminders that cut empty chair time', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Turning Instagram & Facebook commenters into leads', ctaKeyword: 'POST', showPricing: false },
      { title: 'Before vs after: a clinic front desk with automation', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Built in days, not months of agency meetings', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Simple monthly social posting without hiring an agency', ctaKeyword: 'POST', showPricing: false },
      { title: 'Ready to automate your industry? Message BOT', ctaKeyword: 'BOT', showPricing: false },
      { title: 'See real industry workflows at abduldev.tech', ctaKeyword: 'BOT', showPricing: false },
    ],
  },
  {
    key: 'myths_bts',
    name: 'Scroll-Stopping Myths, Mistakes & Behind-the-Scenes',
    description:
      'Focus on debunking bot myths and everyday owner mistakes: why leads ghost on WhatsApp, handling frustrated customers calmly, manual replies at 1 AM vs instant bot, keeping full control of your existing number, and behind-the-scenes of automated daily posting.',
    fallbackTopics: [
      { title: 'Why leads ghost you on WhatsApp', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Myth: A bot sounds robotic to buyers', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Handling frustrated customers before stepping in', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Replying at 1 AM vs letting a bot handle it', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Yes, you keep 100% control of your number', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Behind the scenes of automated daily posting', ctaKeyword: 'POST', showPricing: false },
      { title: '3 myths stopping small shops from automating', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Why voice notes slow down your sales team', ctaKeyword: 'BOT', showPricing: false },
      { title: 'The hidden friction in "DM us for details"', ctaKeyword: 'BOT', showPricing: false },
      { title: 'What a clean bot setup actually includes', ctaKeyword: 'BOT', showPricing: true },
      { title: 'How human takeover works in one click', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Why inconsistent social posting hurts trust', ctaKeyword: 'POST', showPricing: false },
      { title: 'Stop copy-pasting the same price list all day', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Ordering bot vs messy PDF menu chats', ctaKeyword: 'BOT', showPricing: true },
      { title: 'What happens when 15 buyers message at once', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Why your website should feed leads into WhatsApp', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Mistake: Running ads without instant chat follow-up', ctaKeyword: 'BOT', showPricing: false },
      { title: 'How daily posting runs while you focus on delivery', ctaKeyword: 'POST', showPricing: false },
      { title: 'What a good first bot message looks like', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Why customers hate waiting until business hours', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Clean lead lists vs scrolling old chat threads', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Do you need technical skills to run a bot?', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Behind the scenes: turning topics into scheduled posts', ctaKeyword: 'POST', showPricing: false },
      { title: 'Why clear call-to-action keywords get more replies', ctaKeyword: 'POST', showPricing: false },
      { title: 'Common mistakes when building your first FAQ flow', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Keep your existing business number intact', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Test a live bot conversation before deciding', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Message me BOT to see the real setup', ctaKeyword: 'BOT', showPricing: false },
    ],
  },
  {
    key: 'speed_to_lead',
    name: 'Speed-to-Lead & Ad Conversion',
    description:
      'Focus on converting paid ads and organic traffic fast: the 5-minute reply rule, wasted ad spend from slow replies, auto-qualifying leads with 3 smart questions, and holiday/weekend bookings on autopilot.',
    fallbackTopics: [
      { title: 'The 5-minute reply rule for small businesses', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Wasted ad spend starts with slow replies', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Auto-qualify leads with 3 simple questions', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Holiday & weekend bookings on autopilot', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Convert ad clicks faster with instant WhatsApp bots', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Why prospects message 3 competitors at once', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Turn Facebook post comments into warm leads', ctaKeyword: 'POST', showPricing: false },
      { title: 'How fast replies protect your ad budget', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Capture name, need, and budget automatically', ctaKeyword: 'BOT', showPricing: false },
      { title: 'A conversion-ready website paired with WhatsApp', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Stop letting weekend inquiries go cold till Monday', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Consistent posting warms buyers before they message', ctaKeyword: 'POST', showPricing: false },
      { title: 'Why speed beats long sales scripts', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Take paid-ready food & product orders in chat', ctaKeyword: 'BOT', showPricing: true },
      { title: 'Filter serious buyers from window shoppers', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Daily social automation for steady inbound leads', ctaKeyword: 'POST', showPricing: true },
      { title: 'What happens in the first 30 seconds after an ad click', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Instant booking links inside WhatsApp replies', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Why manual follow-up breaks during peak hours', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Automated comment replies that drive site visits', ctaKeyword: 'POST', showPricing: false },
      { title: 'Keep every ad lead organized in one dashboard', ctaKeyword: 'BOT', showPricing: false },
      { title: 'How clinics and salons fill last-minute slots', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Real estate leads qualified before you call back', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Simple checkout steps inside WhatsApp', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Make every campaign dollar work harder', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Zero manual posting stress during busy sales weeks', ctaKeyword: 'POST', showPricing: false },
      { title: 'Fast replies win trust before price even comes up', ctaKeyword: 'BOT', showPricing: false },
      { title: 'Message me BOT for a live speed-to-lead demo', ctaKeyword: 'BOT', showPricing: false },
    ],
  },
];

const EXTRA_CYCLE1_CAROUSELS = [
  {
    title: 'Booking links inside WhatsApp replies',
    ctaKeyword: 'BOT',
    angleHint: 'Send instant calendar/booking links the moment a prospect asks for availability.',
    showPricing: false,
  },
  {
    title: 'Auto-replying to Facebook post comments',
    ctaKeyword: 'POST',
    angleHint: 'Turning public post comments into immediate site visits and demo leads.',
    showPricing: false,
  },
  {
    title: 'Turn weekend inquiries into Monday bookings',
    ctaKeyword: 'BOT',
    angleHint: 'Capturing weekend shoppers cleanly while your team rests.',
    showPricing: false,
  },
];

export const LOCKED_CLIP_SLOTS = [
  {
    slotIndex: 5,
    title: 'Demo 1 — WhatsApp order bot & quick item list',
    clipPath: 'clips/whatsapp_order_bot_premium.mp4',
    ctaKeyword: 'BOT',
    angleHint:
      'Real screen recording showing customers picking items from a clean WhatsApp list and capturing orders automatically.',
  },
  {
    slotIndex: 15,
    title: 'Demo 2 — Automated social media posting system',
    clipPath: 'clips/auto_posting_premium.mp4',
    ctaKeyword: 'POST',
    angleHint:
      'Real screen recording showing how typing three words automatically creates and schedules daily social posts.',
  },
  {
    slotIndex: 25,
    title: 'Demo 3 — Restaurant WhatsApp ordering bot & full menu',
    clipPath: 'clips/restaurant_order_bot_premium.mp4',
    ctaKeyword: 'BOT',
    angleHint:
      'Real screen recording showing a restaurant WhatsApp bot displaying the full menu and taking orders automatically.',
  },
];

export function syncLockedClipsInTopics(topics) {
  if (!Array.isArray(topics) || topics.length === 0) {
    return { topics, changed: false };
  }
  const clipBySlot = new Map(LOCKED_CLIP_SLOTS.map((c) => [c.slotIndex, c]));
  let changed = false;

  const updated = topics.map((t) => {
    const locked = clipBySlot.get(t.index);
    if (!locked) return t;
    if (
      t.type === 'clip' &&
      t.clipPath === locked.clipPath &&
      t.title === locked.title &&
      t.ctaKeyword === locked.ctaKeyword &&
      t.angleHint === locked.angleHint
    ) {
      return t;
    }
    changed = true;
    return {
      ...t,
      type: 'clip',
      title: locked.title,
      clipPath: locked.clipPath,
      ctaKeyword: locked.ctaKeyword,
      showPricing: false,
      angleHint: locked.angleHint,
    };
  });

  return { topics: updated, changed };
}

export function getCurrentUtcYearMonth(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getDaysInMonth(yearMonth) {
  const [yStr, mStr] = String(yearMonth || '').split('-');
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getNextYearMonth(yearMonth) {
  const [yStr, mStr] = String(yearMonth || '').split('-');
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return getCurrentUtcYearMonth();
  }
  const nextDate = new Date(Date.UTC(year, month, 1)); // month is 1-indexed so month = next 0-indexed month
  return getCurrentUtcYearMonth(nextDate);
}

export function getThemeForCycle(cycleNumber) {
  if (cycleNumber <= 1) {
    return {
      key: 'core',
      name: 'Core Small-Business Automation & Demos',
      description: 'Core problems, ROI workflows, open pricing, and 3 real demo recordings.',
      fallbackTopics: [],
    };
  }
  const idx = (cycleNumber - 2) % MONTHLY_THEMES.length;
  return MONTHLY_THEMES[idx];
}

function enforceExactPricingCount(carousels, targetCount = 4) {
  const normalized = carousels.map((c) => ({
    ...c,
    showPricing: Boolean(c.showPricing),
  }));

  let count = normalized.filter((c) => c.showPricing).length;
  if (count > targetCount) {
    let kept = 0;
    for (const item of normalized) {
      if (item.showPricing) {
        if (kept < targetCount) {
          kept += 1;
        } else {
          item.showPricing = false;
        }
      }
    }
  } else if (count < targetCount && normalized.length > 0) {
    const step = Math.max(1, Math.floor(normalized.length / targetCount));
    for (let i = Math.min(3, normalized.length - 1); i < normalized.length && count < targetCount; i += step) {
      if (!normalized[i].showPricing) {
        normalized[i].showPricing = true;
        count += 1;
      }
    }
    for (let i = 0; i < normalized.length && count < targetCount; i += 1) {
      if (!normalized[i].showPricing) {
        normalized[i].showPricing = true;
        count += 1;
      }
    }
  }
  return normalized;
}

function assembleMonthWithLockedClips(carousels, daysInMonth) {
  const clipBySlot = new Map(LOCKED_CLIP_SLOTS.map((c) => [c.slotIndex, c]));
  const neededCarousels = Math.max(0, daysInMonth - LOCKED_CLIP_SLOTS.length);
  const readyCarousels = enforceExactPricingCount(carousels.slice(0, neededCarousels), 4);

  const topics = [];
  let cIdx = 0;

  for (let slot = 1; slot <= daysInMonth; slot += 1) {
    const clip = clipBySlot.get(slot);
    if (clip) {
      topics.push({
        index: slot,
        type: 'clip',
        title: clip.title,
        clipPath: clip.clipPath,
        ctaKeyword: clip.ctaKeyword,
        angleHint: clip.angleHint,
        showPricing: false,
      });
    } else {
      const item = readyCarousels[cIdx] || {
        title: `Automation insight #${slot} for small businesses`,
        ctaKeyword: 'BOT',
        angleHint: 'Practical automation tip for small business owners.',
        showPricing: false,
      };
      cIdx += 1;
      topics.push({
        index: slot,
        type: 'carousel',
        title: item.title,
        ctaKeyword: item.ctaKeyword === 'POST' ? 'POST' : 'BOT',
        angleHint: item.angleHint || item.title,
        showPricing: Boolean(item.showPricing),
      });
    }
  }

  return topics;
}

async function generateCarouselsWithOpenAI({
  count,
  theme,
  cycleNumber,
  yearMonth,
  previousTitles = [],
  pricingCount = 4,
}) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY not configured');
  }

  const client = new OpenAI({ apiKey });
  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  const avoidList = previousTitles.slice(-60).join(' | ');

  const systemPrompt = `You plan monthly social media carousel topics for "Abdul Dev" (abduldev.tech).
Audience: Global small business owners (UK, UAE, US, New Zealand, Europe — shops, clinics, restaurants, online stores, real estate, service businesses). NEVER Pakistan.
Language: English ONLY. Currency: USD ($) ONLY.
NEVER invent fake stats, percentages, reviews, or client names.
Return ONLY valid JSON: { "topics": [ { "title": "...", "ctaKeyword": "BOT" | "POST", "angleHint": "...", "showPricing": boolean } ] }`;

  const userPrompt = [
    `Generate EXACTLY ${count} fresh, non-duplicate carousel topics for ${yearMonth} (Cycle ${cycleNumber}).`,
    `Monthly Theme: ${theme.name}`,
    `Theme focus: ${theme.description}`,
    `Mark EXACTLY ${pricingCount} topics with "showPricing": true (for open pricing / package posts) and all remaining ${
      count - pricingCount
    } topics with "showPricing": false.`,
    'Use "ctaKeyword": "POST" for topics about social-media posting automation, and "BOT" for all chatbot/ordering/website topics.',
    'Keep each title punchy (4 to 9 words).',
    avoidList ? `Do NOT repeat or closely paraphrase these previous titles: ${avoidList}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const completion = await client.chat.completions.create({
    model,
    response_format: { type: 'json_object' },
    temperature: 0.8,
    max_tokens: 2600,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const raw = completion.choices?.[0]?.message?.content?.trim();
  if (!raw) throw new Error('OpenAI returned empty topic plan.');

  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.topics) || parsed.topics.length === 0) {
    throw new Error('OpenAI JSON missing topics array.');
  }

  return parsed.topics.map((t) => ({
    title: String(t.title || '').trim(),
    ctaKeyword: t.ctaKeyword === 'POST' ? 'POST' : 'BOT',
    angleHint: String(t.angleHint || t.title || '').trim(),
    showPricing: Boolean(t.showPricing),
  })).filter((t) => t.title);
}

/**
 * Builds Cycle 1 (base 28 topics + extra carousels if daysInMonth > 28)
 * or Cycle 2+ (themed month with daysInMonth - 3 carousels + 3 locked demo clips).
 */
export async function generateMonthPlan({
  yearMonth = getCurrentUtcYearMonth(),
  cycleNumber = 1,
  previousTitles = [],
  mock = false,
  onWarn = null,
} = {}) {
  const daysInMonth = getDaysInMonth(yearMonth);
  const theme = getThemeForCycle(cycleNumber);

  // Cycle 1: Preserve existing 28 topics as base, and generate extra daysInMonth - 28 carousels if needed
  if (cycleNumber <= 1) {
    const base = BASE_TOPICS.map((t) => ({ ...t }));
    const extraCount = Math.max(0, daysInMonth - base.length);

    if (extraCount === 0) {
      return {
        activeMonth: yearMonth,
        daysInMonth,
        cycleNumber: 1,
        cycleTheme: theme.name,
        topics: base.slice(0, daysInMonth),
        usedFallback: false,
      };
    }

    let extras = [];
    let usedFallback = false;
    if (!mock && process.env.OPENAI_API_KEY?.trim()) {
      try {
        extras = await generateCarouselsWithOpenAI({
          count: extraCount,
          theme: MONTHLY_THEMES[0],
          cycleNumber: 1,
          yearMonth,
          previousTitles: base.map((b) => b.title),
          pricingCount: 0, // Base already has 4 strategic pricing topics
        });
      } catch (err) {
        usedFallback = true;
        if (onWarn) onWarn(`OpenAI extra topic generation failed (${err.message}); using fallback topics.`);
      }
    } else {
      usedFallback = !mock;
    }

    while (extras.length < extraCount) {
      const fb = EXTRA_CYCLE1_CAROUSELS[extras.length % EXTRA_CYCLE1_CAROUSELS.length];
      extras.push({ ...fb, showPricing: false });
    }

    const combined = [
      ...base,
      ...extras.slice(0, extraCount).map((item, idx) => ({
        index: base.length + idx + 1,
        type: 'carousel',
        title: item.title,
        ctaKeyword: item.ctaKeyword === 'POST' ? 'POST' : 'BOT',
        angleHint: item.angleHint || item.title,
        showPricing: false,
      })),
    ];

    return {
      activeMonth: yearMonth,
      daysInMonth,
      cycleNumber: 1,
      cycleTheme: theme.name,
      topics: combined,
      usedFallback,
    };
  }

  // Cycle 2+: Generate daysInMonth - 3 fresh carousels + 3 locked clips
  const carouselCount = Math.max(0, daysInMonth - LOCKED_CLIP_SLOTS.length);
  let carousels = [];
  let usedFallback = false;

  if (!mock && process.env.OPENAI_API_KEY?.trim()) {
    try {
      carousels = await generateCarouselsWithOpenAI({
        count: carouselCount,
        theme,
        cycleNumber,
        yearMonth,
        previousTitles,
        pricingCount: 4,
      });
    } catch (err) {
      usedFallback = true;
      if (onWarn) onWarn(`OpenAI monthly topic generation failed (${err.message}); falling back to themed base topics.`);
    }
  } else {
    usedFallback = !mock;
  }

  // Fill any missing slots cleanly from the theme's deterministic fallback pool + BASE_TOPICS
  const pool = [
    ...theme.fallbackTopics.map((t) => ({ ...t, angleHint: t.title })),
    ...BASE_TOPICS.filter((t) => t.type === 'carousel'),
  ];
  let poolIdx = 0;
  while (carousels.length < carouselCount) {
    const candidate = pool[poolIdx % pool.length];
    poolIdx += 1;
    carousels.push({
      title: candidate.title,
      ctaKeyword: candidate.ctaKeyword,
      angleHint: candidate.angleHint || candidate.title,
      showPricing: Boolean(candidate.showPricing),
    });
  }

  const topics = assembleMonthWithLockedClips(carousels, daysInMonth);
  return {
    activeMonth: yearMonth,
    daysInMonth,
    cycleNumber,
    cycleTheme: theme.name,
    topics,
    usedFallback,
  };
}
