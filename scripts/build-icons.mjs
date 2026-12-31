// Builds every CoachFolio icon: the apps' from the "Shared bar" mark, the
// landing page's from the wordmark.
//
//   node scripts/build-icons.mjs
//
// Writes the SVG sources to docs/brand/, rasterizes them with sharp into each
// app's assets/images/ and the landing page's public/, and renders a contact
// sheet (docs/brand/icon-preview.png) to check them by eye.
//
// Words are drawn as outlines from the apps' own fonts (Manrope for the
// wordmark, DM Sans for the tagline), so the SVGs render the same on any
// machine whatever fonts it has installed.

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import opentype from 'opentype.js';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'docs/brand');
mkdirSync(brandDir, { recursive: true });

// The palette from packages/theme and the landing page.
const FOREST = '#183B32';
const CREAM = '#F7F5EF';
const TERRACOTTA = '#C96F4A';
const SAGE = '#DDE7DC';

// The logo's own colours, `logoForest` and `logoCream` in packages/theme. The
// apps' splash backgrounds (app.json) use the first two.
const LOGO_FOREST = '#1A352E';
const LOGO_CREAM = '#F1EBDD';
const LOGO_ORANGE = '#D9783F';

const fontsFrom = createRequire(join(root, 'mobile/coaches/package.json'));
const heading = opentype.loadSync(fontsFrom.resolve('@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf'));
const body = opentype.loadSync(fontsFrom.resolve('@expo-google-fonts/dm-sans/500Medium/DMSans_500Medium.ttf'));

/** Android crops the adaptive foreground to a circle this wide, centred on 1024. */
const ADAPTIVE_SAFE_DIAMETER = 660;

/** How far the "Shared bar" ink reaches from the centre of its 1024 square: the ends of the bar. */
const SHARED_BAR_RADIUS = 332;

/**
 * The "Shared bar" mark: one barbell, the coach's plates on one side and the
 * client's (always orange) on the other. Drawn on a 1024 square and scaled
 * about its centre.
 */
function sharedBar(scale, coachSide, clientSide) {
  const plate = (x, y, width, height, rx, fill) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}" fill="${fill}"/>`;
  return (
    `<g transform="translate(512 512) scale(${Number(scale.toFixed(4))}) rotate(-35) translate(-512 -512)">` +
    plate(180, 480, 664, 64, 32, coachSide) +
    plate(330, 322, 92, 380, 36, coachSide) +
    plate(226, 382, 80, 260, 34, coachSide) +
    plate(602, 322, 92, 380, 36, clientSide) +
    plate(718, 382, 80, 260, 34, clientSide) +
    `</g>`
  );
}

/** Glyph outlines for `text` at `size`, with tracking as a fraction of the size. */
function outline(font, text, size, tracking) {
  const scale = size / font.unitsPerEm;
  const path = new opentype.Path();
  let x = 0;
  const glyphs = font.stringToGlyphs(text);
  glyphs.forEach((glyph, index) => {
    path.extend(glyph.getPath(x, 0, size));
    x += glyph.advanceWidth * scale + tracking * size;
    const next = glyphs[index + 1];
    if (next) x += font.getKerningValue(glyph, next) * scale;
  });
  return path;
}

/**
 * The wordmark: `text` in cream, tight and heavy, with a terracotta bar under
 * it — the bar as wide as the word, an eighth of the cap height thick, half its
 * thickness below the baseline. Sized so the word's ink is `width` wide (or
 * `height` tall, for one letter), and the whole block sits a little above the
 * centre of a `canvas`-sized square, which reads as centred.
 */
function wordmark(text, { canvas, width, height, minBarWidth = 0, font = heading, tracking = -0.02, lift = 0.03 }) {
  const probe = outline(font, text, 100, tracking).getBoundingBox();
  const size = width ? (100 * width) / (probe.x2 - probe.x1) : (100 * height) / (probe.y2 - probe.y1);
  const path = outline(font, text, size, tracking);
  const ink = path.getBoundingBox();

  const capHeight = (font.tables.os2.sCapHeight / font.unitsPerEm) * size;
  const bar = capHeight / 8;
  const gap = bar / 2;
  const barWidth = Math.max(ink.x2 - ink.x1, minBarWidth);

  // Ink runs from the top of the tallest letter to the bottom of the bar; the
  // baseline is y = 0 in the outline's coordinates.
  const blockTop = ink.y1;
  const blockBottom = Math.max(ink.y2, 0) + gap + bar;
  const dx = canvas / 2 - (ink.x1 + ink.x2) / 2;
  const dy = canvas / 2 - (blockTop + blockBottom) / 2 - lift * canvas;

  const barX = canvas / 2 - barWidth / 2;
  const barY = Math.max(ink.y2, 0) + gap + dy;
  const box = {
    x1: Math.min(ink.x1 + dx, barX),
    x2: Math.max(ink.x2 + dx, barX + barWidth),
    y1: blockTop + dy,
    y2: barY + bar,
  };
  const svg = (wordColor = CREAM, barColor = TERRACOTTA) =>
    `<g><path transform="translate(${dx.toFixed(2)} ${dy.toFixed(2)})" fill="${wordColor}" d="${path.toPathData(2)}"/>` +
    `<rect x="${barX.toFixed(2)}" y="${barY.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${bar.toFixed(2)}" fill="${barColor}"/></g>`;
  return { svg, box };
}

const doc = (size, content, background) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="0 0 ${size.w} ${size.h}">` +
  (background ? `<rect width="100%" height="100%" fill="${background}"/>` : '') +
  `${content}</svg>\n`;

const square = (n) => ({ w: n, h: n });
const written = [];

async function emit(name, svg, outputs) {
  const source = join(brandDir, `${name}.svg`);
  writeFileSync(source, svg);
  for (const { file, size } of outputs) {
    mkdirSync(dirname(file), { recursive: true });
    await sharp(Buffer.from(svg), { density: 72 * (size / svgWidth(svg)) })
      .resize(size, Math.round((size * svgHeight(svg)) / svgWidth(svg)))
      .png({ compressionLevel: 9 })
      .toFile(file);
    written.push({ file, size });
  }
}
const svgWidth = (svg) => Number(/width="(\d+)"/.exec(svg)[1]);
const svgHeight = (svg) => Number(/height="(\d+)"/.exec(svg)[1]);

function assertInsideSafeCircle(name, reach) {
  const radius = ADAPTIVE_SAFE_DIAMETER / 2;
  if (reach > radius) {
    throw new Error(`${name}: ink reaches ${reach.toFixed(1)}px from the centre, outside the ${radius}px safe circle`);
  }
  console.log(`${name}: ink within ${reach.toFixed(1)}px of centre (safe radius ${radius}px)`);
}

const apps = [
  { dir: 'mobile/coaches', key: 'coach', background: LOGO_FOREST, coachSide: LOGO_CREAM },
  { dir: 'mobile/clients', key: 'client', background: LOGO_CREAM, coachSide: LOGO_FOREST },
];

for (const app of apps) {
  const images = join(root, app.dir, 'assets/images');
  const mark = (scale) => sharedBar(scale, app.coachSide, LOGO_ORANGE);
  const whiteMark = (scale) => sharedBar(scale, '#FFFFFF', '#FFFFFF');

  // App Store and Play Store icon: opaque, full bleed, the OS masks it.
  await emit(`icon-${app.key}`, doc(square(1024), mark(1), app.background), [{ file: join(images, 'icon.png'), size: 1024 }]);

  // Android adaptive icon: launchers show the middle 72 of 108dp, so shrinking
  // the mark by that much makes it look the size it is in icon.png.
  const adaptiveScale = 72 / 108;
  assertInsideSafeCircle(`${app.key} adaptive foreground`, SHARED_BAR_RADIUS * adaptiveScale);
  await emit(`adaptive-foreground-${app.key}`, doc(square(1024), mark(adaptiveScale)), [
    { file: join(images, 'android-icon-foreground.png'), size: 1024 },
  ]);
  // Android 13 themed icons tint this one colour, so both sides are white.
  await emit(`adaptive-monochrome-${app.key}`, doc(square(1024), whiteMark(adaptiveScale)), [
    { file: join(images, 'android-icon-monochrome.png'), size: 1024 },
  ]);
  await emit(`adaptive-background-${app.key}`, doc(square(1024), '', app.background), [
    { file: join(images, 'android-icon-background.png'), size: 1024 },
  ]);

  // Splash: transparent, drawn over the splash background in app.json, which
  // is the app's logo background.
  await emit(`splash-${app.key}`, doc(square(1024), mark(1)), [{ file: join(images, 'splash-icon.png'), size: 1024 }]);

  // Favicon and Android status bar icon: tiny, so the mark fills more of them.
  await emit(`favicon-${app.key}`, doc(square(1024), mark(1.25), app.background), [
    { file: join(images, 'favicon.png'), size: 48 },
    { file: join(images, 'favicon-32.png'), size: 32 },
    { file: join(images, 'favicon-16.png'), size: 16 },
  ]);
  await emit(`notification-${app.key}`, doc(square(1024), whiteMark(1.4)), [
    { file: join(images, 'notification-icon.png'), size: 96 },
  ]);
}

// Landing page: a `cf` monogram favicon and the Open Graph card.
const landing = join(root, 'landing-page/public');
const monogram = wordmark('cf', { canvas: 48, height: 0.52 * 48, lift: 0.02 });
await emit('favicon-landing', doc(square(48), monogram.svg(), FOREST), [
  { file: join(landing, 'favicon.png'), size: 48 },
  { file: join(brandDir, 'favicon-landing-32.png'), size: 32 },
  { file: join(brandDir, 'favicon-landing-16.png'), size: 16 },
]);
writeFileSync(
  join(landing, 'favicon.ico'),
  await ico([
    join(brandDir, 'favicon-landing-16.png'),
    join(brandDir, 'favicon-landing-32.png'),
    join(landing, 'favicon.png'),
  ]),
);

const og = wordmark('CoachFolio', { canvas: 1200, width: 600, lift: 0.07 });
const ogShift = (630 - 1200) / 2; // wordmark() centres on a square; move it into the 630-tall card.
const tagline = outline(body, 'Coaching, without the chaos.', 40, 0);
const taglineBox = tagline.getBoundingBox();
const taglineX = 600 - (taglineBox.x1 + taglineBox.x2) / 2;
const taglineY = og.box.y2 + ogShift + 72;
await emit(
  'og-image',
  doc(
    { w: 1200, h: 630 },
    `<g transform="translate(0 ${ogShift})">${og.svg()}</g>` +
      `<path transform="translate(${taglineX.toFixed(2)} ${taglineY.toFixed(2)})" fill="${SAGE}" d="${tagline.toPathData(2)}"/>`,
    FOREST,
  ),
  [{ file: join(landing, 'og-image.png'), size: 1200 }],
);

/** An .ico holding PNG images, which every current browser reads. */
async function ico(files) {
  const images = await Promise.all(
    files.map(async (file) => ({ data: await sharp(file).png().toBuffer(), size: (await sharp(file).metadata()).width })),
  );
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ data, size }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

await contactSheet();

/**
 * Every generated image at its real size and at 48px, and each adaptive
 * foreground on its background layer under a circle and a squircle mask, with
 * the safe circle drawn in.
 */
async function contactSheet() {
  const label = (text, x, y) => {
    const path = outline(body, text, 22, 0);
    return `<path transform="translate(${x} ${y})" fill="#252B28" d="${path.toPathData(1)}"/>`;
  };
  const dataUri = async (file, size) =>
    `data:image/png;base64,${(await sharp(file).resize(size, Math.round(size * ((await sharp(file).metadata()).height / (await sharp(file).metadata()).width))).png().toBuffer()).toString('base64')}`;

  const pad = 40;
  const items = [];
  let x = pad;
  let y = pad + 30;
  let rowHeight = 0;
  const sheetWidth = 4400;

  for (const { file, size } of written) {
    if (file.includes('favicon-landing-')) continue; // only inputs to the .ico
    const meta = await sharp(file).metadata();
    // Wide enough for the label even when the image is tiny.
    const tileWidth = Math.max(meta.width + 48 + 3 * pad, 560);
    if (x + tileWidth > sheetWidth) {
      x = pad;
      y += rowHeight + pad + 30;
      rowHeight = 0;
    }
    const name = file.slice(root.length + 1).replace(/\\/g, '/');
    // A dark checkerboard behind transparent images shows where the cream ink ends.
    items.push(
      `<rect x="${x}" y="${y}" width="${meta.width}" height="${meta.height}" fill="url(#checks)"/>`,
      `<image x="${x}" y="${y}" width="${meta.width}" height="${meta.height}" href="${await dataUri(file, meta.width)}"/>`,
      `<rect x="${x + meta.width + pad}" y="${y}" width="48" height="${Math.round((48 * meta.height) / meta.width)}" fill="url(#checks)"/>`,
      `<image x="${x + meta.width + pad}" y="${y}" width="48" height="${Math.round((48 * meta.height) / meta.width)}" href="${await dataUri(file, 48)}"/>`,
      label(`${name}  ${meta.width}×${meta.height}`, x, y - 10),
    );
    x += tileWidth;
    rowHeight = Math.max(rowHeight, meta.height);
    void size;
  }

  // Adaptive icons as a launcher shows them.
  x = pad;
  y += rowHeight + pad + 30;
  const radius = ADAPTIVE_SAFE_DIAMETER / 2;
  for (const app of apps) {
    const foreground = await dataUri(join(root, app.dir, 'assets/images/android-icon-foreground.png'), 1024);
    for (const [shape, clip] of [
      ['circle', `<circle cx="512" cy="512" r="512"/>`],
      ['squircle', `<path d="M512 0C870 0 1024 154 1024 512S870 1024 512 1024 0 870 0 512 154 0 512 0Z"/>`],
    ]) {
      const id = `${app.key}-${shape}`;
      items.push(
        `<clipPath id="${id}">${clip}</clipPath>`,
        `<g transform="translate(${x} ${y})"><g clip-path="url(#${id})"><rect width="1024" height="1024" fill="${app.background}"/>` +
          `<image width="1024" height="1024" href="${foreground}"/></g>` +
          `<circle cx="512" cy="512" r="${radius}" fill="none" stroke="#FF3B30" stroke-width="2" stroke-dasharray="12 10"/></g>`,
        `<g transform="translate(${x + 1024 + pad} ${y})"><g transform="scale(${48 / 1024})"><g clip-path="url(#${id})">` +
          `<rect width="1024" height="1024" fill="${app.background}"/><image width="1024" height="1024" href="${foreground}"/></g></g></g>`,
        label(`${app.key} adaptive, ${shape} mask (dashed: ${ADAPTIVE_SAFE_DIAMETER}px safe circle)`, x, y - 10),
      );
      x += 1024 + 48 + 3 * pad;
      if (x + 1024 > sheetWidth) {
        x = pad;
        y += 1024 + pad + 30;
      }
    }
  }
  const height = y + (x === pad ? 0 : 1024) + pad;

  const sheet =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidth}" height="${height}" viewBox="0 0 ${sheetWidth} ${height}">` +
    `<defs><pattern id="checks" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#3A4A44"/>` +
    `<rect width="8" height="8" fill="#2C3934"/><rect x="8" y="8" width="8" height="8" fill="#2C3934"/></pattern></defs>` +
    `<rect width="100%" height="100%" fill="#FFFFFF"/>${items.join('')}</svg>`;
  await sharp(Buffer.from(sheet)).png({ compressionLevel: 9 }).toFile(join(brandDir, 'icon-preview.png'));
  console.log(`contact sheet: docs/brand/icon-preview.png (${sheetWidth}×${height})`);
}
