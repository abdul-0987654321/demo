import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const WIDTH = 1080;
const HEIGHT = 1350;
const MARGIN_X = 90;
const CONTENT_WIDTH = WIDTH - MARGIN_X * 2; // 900px

const COLORS = {
  dark: '#04342C',
  light: '#E1F5EE',
  mint: '#9FE1CB',
  darkGrid: '#09493E',
  lightGrid: '#CBEBE0',
};

function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Word-wraps text cleanly for SVG <text> rendering without overflow or clipping.
 */
function wrapText(text, fontSize, maxWidthPx, avgCharFactor = 0.54) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const maxChars = Math.max(10, Math.floor(maxWidthPx / (fontSize * avgCharFactor)));
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fitTextBlock(text, { sizes, maxLines, maxWidthPx, avgCharFactor }) {
  for (const fontSize of sizes) {
    const lines = wrapText(text, fontSize, maxWidthPx, avgCharFactor);
    if (lines.length <= maxLines) {
      return { fontSize, lines };
    }
  }
  const smallest = sizes[sizes.length - 1];
  const lines = wrapText(text, smallest, maxWidthPx, avgCharFactor).slice(0, maxLines);
  return { fontSize: smallest, lines };
}

function buildGridSvg(isDark) {
  const stroke = isDark ? COLORS.darkGrid : COLORS.lightGrid;
  const opacity = isDark ? '0.65' : '0.55';
  const lines = [];
  const step = 90;

  for (let x = step; x < WIDTH; x += step) {
    lines.push(
      `<line x1="${x}" y1="0" x2="${x}" y2="${HEIGHT}" stroke="${stroke}" stroke-width="1" opacity="${opacity}" />`
    );
  }
  for (let y = step; y < HEIGHT; y += step) {
    lines.push(
      `<line x1="0" y1="${y}" x2="${WIDTH}" y2="${y}" stroke="${stroke}" stroke-width="1" opacity="${opacity}" />`
    );
  }
  return lines.join('\n');
}

function buildSlideSvg(slide, showPricing = false) {
  const fontFamily = 'Arial, Liberation Sans, DejaVu Sans, sans-serif';
  // Slides 1, 3, 5 = Dark (#04342C); Slides 2, 4 = Light (#E1F5EE)
  const isDark = slide.slideNumber % 2 === 1;
  const bg = isDark ? COLORS.dark : COLORS.light;
  const fg = isDark ? COLORS.light : COLORS.dark;
  const accent = isDark ? COLORS.mint : COLORS.dark;
  const pillBg = isDark ? 'rgba(159, 225, 203, 0.14)' : 'rgba(4, 52, 44, 0.08)';
  const pillBorder = isDark ? COLORS.mint : COLORS.dark;
  const dividerColor = isDark ? COLORS.mint : COLORS.dark;
  const subFg = isDark ? '#CBEBE0' : '#124D43';

  const headlineBlock = fitTextBlock(slide.headline, {
    sizes: [68, 60, 52, 46],
    maxLines: 4,
    maxWidthPx: CONTENT_WIDTH,
    avgCharFactor: 0.56,
  });

  const bodyBlock = fitTextBlock(slide.body, {
    sizes: [36, 33, 30],
    maxLines: slide.slideNumber === 5 ? 4 : 6,
    maxWidthPx: CONTENT_WIDTH,
    avgCharFactor: 0.51,
  });

  const headlineLineHeight = Math.round(headlineBlock.fontSize * 1.18);
  const bodyLineHeight = Math.round(bodyBlock.fontSize * 1.44);

  const labelY = 270;
  const headlineStartY = 395;
  const headlineEndY =
    headlineStartY + (headlineBlock.lines.length - 1) * headlineLineHeight;
  const barY = headlineEndY + 56;
  const bodyStartY = barY + 76;

  const headlineTspans = headlineBlock.lines
    .map(
      (line, idx) =>
        `<tspan x="${MARGIN_X}" y="${headlineStartY + idx * headlineLineHeight}">${escapeXml(
          line
        )}</tspan>`
    )
    .join('');

  const bodyTspans = bodyBlock.lines
    .map(
      (line, idx) =>
        `<tspan x="${MARGIN_X}" y="${bodyStartY + idx * bodyLineHeight}">${escapeXml(
          line
        )}</tspan>`
    )
    .join('');

  const labelText = escapeXml(slide.label);
  const labelWidth = Math.max(190, slide.label.length * 16 + 56);

  const pricingCard =
    slide.slideNumber === 5
      ? showPricing
        ? `<g>
          <rect x="${MARGIN_X}" y="955" width="${CONTENT_WIDTH}" height="156" rx="18" fill="rgba(159, 225, 203, 0.12)" stroke="${COLORS.mint}" stroke-width="2" />
          <text x="${MARGIN_X + 34}" y="1008" font-family="${fontFamily}" font-size="22" font-weight="700" letter-spacing="2" fill="${COLORS.mint}">OPEN PRICING (USD)</text>
          <text x="${MARGIN_X + 34}" y="1052" font-family="${fontFamily}" font-size="27" font-weight="600" fill="${COLORS.light}">WhatsApp Bot $150  ·  Ordering Bot $300  ·  Website $150</text>
          <text x="${MARGIN_X + 34}" y="1088" font-family="${fontFamily}" font-size="25" font-weight="400" fill="${COLORS.mint}">Monthly automation &amp; support: $20/month per platform</text>
        </g>`
        : `<g>
          <rect x="${MARGIN_X}" y="955" width="${CONTENT_WIDTH}" height="148" rx="18" fill="rgba(159, 225, 203, 0.12)" stroke="${COLORS.mint}" stroke-width="2" />
          <text x="${MARGIN_X + 34}" y="1008" font-family="${fontFamily}" font-size="22" font-weight="700" letter-spacing="2" fill="${COLORS.mint}">LIVE DEMOS &amp; SETUP</text>
          <text x="${MARGIN_X + 34}" y="1054" font-family="${fontFamily}" font-size="27" font-weight="600" fill="${COLORS.light}">6 years experience · Real screen-recorded demos</text>
          <text x="${MARGIN_X + 34}" y="1090" font-family="${fontFamily}" font-size="25" font-weight="400" fill="${COLORS.mint}">Fast replies · Built for global small businesses</text>
        </g>`
      : '';

  const footerRight =
    slide.slideNumber < 5
      ? `<text x="${WIDTH - MARGIN_X}" y="1266" text-anchor="end" font-family="${fontFamily}" font-size="26" font-weight="700" fill="${accent}">Swipe -&gt;</text>`
      : `<rect x="${WIDTH - MARGIN_X - 240}" y="1230" width="240" height="52" rx="26" fill="${COLORS.mint}" />
         <text x="${WIDTH - MARGIN_X - 120}" y="1264" text-anchor="middle" font-family="${fontFamily}" font-size="23" font-weight="700" fill="${COLORS.dark}">abduldev.tech</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${bg}" />
  ${buildGridSvg(isDark)}

  <!-- Top Bar -->
  <text x="${MARGIN_X}" y="98" font-family="${fontFamily}" font-size="24" font-weight="700" letter-spacing="3.5" fill="${accent}">ABDUL DEV</text>
  <rect x="${WIDTH - MARGIN_X - 112}" y="64" width="112" height="46" rx="23" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1.5" />
  <text x="${WIDTH - MARGIN_X - 56}" y="95" text-anchor="middle" font-family="${fontFamily}" font-size="22" font-weight="700" fill="${fg}">${slide.slideNumber} / 5</text>
  <line x1="${MARGIN_X}" y1="146" x2="${WIDTH - MARGIN_X}" y2="146" stroke="${dividerColor}" stroke-width="1.5" opacity="0.25" />

  <!-- Slide Section Pill -->
  <rect x="${MARGIN_X}" y="${labelY - 36}" width="${labelWidth}" height="48" rx="24" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1.5" />
  <text x="${MARGIN_X + labelWidth / 2}" y="${labelY - 4}" text-anchor="middle" font-family="${fontFamily}" font-size="21" font-weight="700" letter-spacing="2.5" fill="${accent}">${labelText}</text>

  <!-- Main Headline -->
  <text font-family="${fontFamily}" font-size="${headlineBlock.fontSize}" font-weight="700" fill="${fg}">
    ${headlineTspans}
  </text>

  <!-- Accent Divider -->
  <rect x="${MARGIN_X}" y="${barY}" width="110" height="7" rx="3.5" fill="${accent}" />

  <!-- Body Copy -->
  <text font-family="${fontFamily}" font-size="${bodyBlock.fontSize}" font-weight="400" fill="${subFg}">
    ${bodyTspans}
  </text>

  ${pricingCard}

  <!-- Bottom Footer -->
  <line x1="${MARGIN_X}" y1="1194" x2="${WIDTH - MARGIN_X}" y2="1194" stroke="${dividerColor}" stroke-width="1.5" opacity="0.25" />
  <text x="${MARGIN_X}" y="1266" font-family="${fontFamily}" font-size="26" font-weight="600" fill="${fg}">abduldev.tech</text>
  ${footerRight}
</svg>`;
}

export async function renderCarouselSlides({ slides, outputDir, showPricing = false }) {
  await fs.mkdir(outputDir, { recursive: true });
  const renderedFiles = [];

  for (const slide of slides) {
    const svg = buildSlideSvg(slide, showPricing);
    const pngBuffer = await sharp(Buffer.from(svg))
      .resize(WIDTH, HEIGHT)
      .png({ compressionLevel: 9 })
      .toBuffer();

    const filename = `slide-${slide.slideNumber}.png`;
    const filePath = path.join(outputDir, filename);
    await fs.writeFile(filePath, pngBuffer);
    renderedFiles.push({
      slideNumber: slide.slideNumber,
      filename,
      filePath,
      sizeBytes: pngBuffer.length,
    });
  }

  return renderedFiles;
}
