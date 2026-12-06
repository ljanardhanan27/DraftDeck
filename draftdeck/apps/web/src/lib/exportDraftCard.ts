import type { WinProbabilityResult } from '../engine/winProbability';
import type {
  BrawlerStaticMeta,
  DraftFormat,
  DraftState,
  GameModeId,
  MapStaticMeta,
} from '../types/draft';

export const DRAFT_CARD_WIDTH = 1200;
export const DRAFT_CARD_HEIGHT = 630;

const FONT_STACK = "'Segoe UI', system-ui, -apple-system, sans-serif";
const IMAGE_TIMEOUT_MS = 4000;

const DISCLAIMER =
  "This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: www.supercell.com/fan-content-policy.";

const COLORS = {
  bgTop: '#070C17',
  bgBottom: '#0E1A30',
  panel: '#0D1628',
  panelSoft: '#111C31',
  border: '#26344D',
  text: '#F8FAFC',
  muted: '#94A3B8',
  faint: '#64748B',
  blue: '#3B82F6',
  blueSoft: '#93C5FD',
  red: '#EF4444',
  redSoft: '#FCA5A5',
  green: '#34D399',
} as const;

const MODE_LABELS: Record<GameModeId, string> = {
  gemGrab: 'Gem Grab',
  brawlBall: 'Brawl Ball',
  heist: 'Heist',
  bounty: 'Bounty',
  knockout: 'Knockout',
  hotZone: 'Hot Zone',
};

const FORMAT_LABELS: Record<DraftFormat, string> = {
  RANKED_1221: 'Ranked 1-2-2-1',
  ESPORTS_GLOBAL: 'Esports Global',
  NO_BANS: 'No Bans',
};

export interface DraftCardInput {
  draft: DraftState;
  map: MapStaticMeta;
  brawlers: Record<number, BrawlerStaticMeta>;
  winProbability: WinProbabilityResult;
  generatedAt?: Date;
}

/** Stable download name, e.g. `draftdeck-belle-s-rock-20261206.png`. */
export function getDraftCardFilename(map: MapStaticMeta, generatedAt = new Date()): string {
  const stamp = `${generatedAt.getUTCFullYear()}${String(
    generatedAt.getUTCMonth() + 1
  ).padStart(2, '0')}${String(generatedAt.getUTCDate()).padStart(2, '0')}`;
  const slug =
    map.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'draft';

  return `draftdeck-${slug}-${stamp}.png`;
}

function font(size: number, weight: number | string = 400, style = 'normal'): string {
  return `${style} ${weight} ${size}px ${FONT_STACK}`;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;

  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const words = text.split(' ');
  const lines: string[] = [];
  let wordIndex = 0;

  while (wordIndex < words.length && lines.length < maxLines) {
    let line = words[wordIndex]!;
    wordIndex += 1;

    while (wordIndex < words.length) {
      const candidate = `${line} ${words[wordIndex]}`;
      if (ctx.measureText(candidate).width > maxWidth) break;
      line = candidate;
      wordIndex += 1;
    }

    lines.push(line);
  }

  const truncated = wordIndex < words.length;

  lines.forEach((line, index) => {
    const isLast = index === lines.length - 1;
    const content =
      truncated && isLast
        ? `${truncateText(ctx, line, maxWidth - 10).replace(/…$/, '')}…`
        : line;
    ctx.fillText(content, x, y + index * lineHeight);
  });
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }

    const image = new Image();
    let settled = false;
    let timer: number | null = null;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) window.clearTimeout(timer);
      resolve(result);
    };

    timer = window.setTimeout(() => finish(null), IMAGE_TIMEOUT_MS);

    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  ctx.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight
  );
}

function drawBrawlerToken(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    size: number;
    ring: string;
    brawler?: BrawlerStaticMeta;
    image?: HTMLImageElement | null;
    ban?: boolean;
  }
): void {
  const { x, y, size, ring, brawler, image, ban = false } = options;
  const radius = size * 0.18;

  roundedRect(ctx, x, y, size, size, radius);
  ctx.fillStyle = COLORS.panel;
  ctx.fill();

  ctx.save();
  roundedRect(ctx, x, y, size, size, radius);
  ctx.clip();

  if (image && brawler) {
    drawImageCover(ctx, image, x, y, size, size);
  } else {
    const glow = ctx.createLinearGradient(x, y, x + size, y + size);
    glow.addColorStop(0, `${ring}55`);
    glow.addColorStop(1, COLORS.panelSoft);
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, size, size);

    if (brawler) {
      ctx.fillStyle = COLORS.text;
      ctx.font = font(size * 0.34, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(brawler.name.slice(0, 2).toUpperCase(), x + size / 2, y + size / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  if (ban) {
    ctx.fillStyle = 'rgba(7, 12, 23, 0.58)';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = Math.max(2, size * 0.06);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.18, y + size * 0.18);
    ctx.lineTo(x + size * 0.82, y + size * 0.82);
    ctx.stroke();
  }

  ctx.restore();

  roundedRect(ctx, x, y, size, size, radius);
  ctx.lineWidth = Math.max(2, size * 0.035);
  ctx.strokeStyle = ring;
  ctx.stroke();
}

function drawMapThumb(
  ctx: CanvasRenderingContext2D,
  map: MapStaticMeta,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const radius = 14;

  ctx.save();
  roundedRect(ctx, x, y, width, height, radius);
  ctx.clip();

  if (image) {
    drawImageCover(ctx, image, x, y, width, height);
  } else {
    const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
    gradient.addColorStop(0, '#1E3A8A');
    gradient.addColorStop(1, '#0F172A');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = COLORS.blueSoft;
    ctx.font = font(13, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(MODE_LABELS[map.mode].toUpperCase(), x + width / 2, y + height / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  ctx.restore();

  roundedRect(ctx, x, y, width, height, radius);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawAdvantage(
  ctx: CanvasRenderingContext2D,
  result: WinProbabilityResult,
  x: number,
  y: number,
  width: number
): void {
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = COLORS.muted;
  ctx.font = font(11, 800);
  ctx.fillText('LIVE DRAFT ADVANTAGE', x, y + 14);

  const sourceLabel = result.source === 'MODEL' ? 'STAGE 2 ML' : 'HEURISTIC';
  ctx.font = font(10, 800);
  const pillWidth = ctx.measureText(sourceLabel).width + 20;
  roundedRect(ctx, x + width - pillWidth, y, pillWidth, 22, 11);
  ctx.fillStyle = result.source === 'MODEL' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(148, 163, 184, 0.14)';
  ctx.fill();
  ctx.fillStyle = result.source === 'MODEL' ? COLORS.green : COLORS.muted;
  ctx.textAlign = 'center';
  ctx.fillText(sourceLabel, x + width - pillWidth / 2, y + 15);
  ctx.textAlign = 'left';

  ctx.font = font(34, 800);
  ctx.fillStyle = COLORS.blueSoft;
  ctx.fillText(`Blue ${result.blue}%`, x, y + 62);
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.redSoft;
  ctx.fillText(`${result.red}% Red`, x + width, y + 62);
  ctx.textAlign = 'left';

  const barY = y + 76;
  const barHeight = 14;
  roundedRect(ctx, x, barY, width, barHeight, barHeight / 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  ctx.save();
  roundedRect(ctx, x, barY, width, barHeight, barHeight / 2);
  ctx.clip();
  const blueWidth = Math.round((width * result.blue) / 100);
  ctx.fillStyle = COLORS.blue;
  ctx.fillRect(x, barY, blueWidth, barHeight);
  ctx.fillStyle = COLORS.red;
  ctx.fillRect(x + blueWidth, barY, width - blueWidth, barHeight);
  ctx.restore();

  roundedRect(ctx, x, barY, width, barHeight, barHeight / 2);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawTeamColumn(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    width: number;
    team: 'BLUE' | 'RED';
    picks: number[];
    bans: number[];
    brawlers: Record<number, BrawlerStaticMeta>;
    images: Map<number, HTMLImageElement | null>;
  }
): void {
  const { x, y, width, team, picks, bans, brawlers, images } = options;
  const color = team === 'BLUE' ? COLORS.blue : COLORS.red;
  const soft = team === 'BLUE' ? COLORS.blueSoft : COLORS.redSoft;

  ctx.font = font(15, 800);
  ctx.fillStyle = soft;
  ctx.fillText(team === 'BLUE' ? 'YOUR TEAM (BLUE)' : 'ENEMY TEAM (RED)', x, y + 15);

  const tokenSize = 112;
  const gap = 20;
  const totalWidth = tokenSize * 3 + gap * 2;
  const startX = x + (width - totalWidth) / 2;
  const tokenY = y + 32;

  for (let index = 0; index < 3; index += 1) {
    const tokenX = startX + index * (tokenSize + gap);
    const brawlerId = picks[index];
    const brawler = brawlerId ? brawlers[brawlerId] : undefined;

    if (!brawler) {
      ctx.setLineDash([7, 7]);
      roundedRect(ctx, tokenX, tokenY, tokenSize, tokenSize, tokenSize * 0.18);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.faint;
      ctx.font = font(12, 700);
      ctx.textAlign = 'center';
      ctx.fillText(`PICK ${index + 1}`, tokenX + tokenSize / 2, tokenY + tokenSize / 2 + 4);
      ctx.textAlign = 'left';
      continue;
    }

    drawBrawlerToken(ctx, {
      x: tokenX,
      y: tokenY,
      size: tokenSize,
      ring: color,
      brawler,
      image: images.get(brawler.id) ?? null,
    });

    ctx.fillStyle = COLORS.text;
    ctx.font = font(15, 700);
    ctx.textAlign = 'center';
    ctx.fillText(
      truncateText(ctx, brawler.name, tokenSize + 18),
      tokenX + tokenSize / 2,
      tokenY + tokenSize + 22
    );
    ctx.textAlign = 'left';
  }

  const banLabelY = tokenY + tokenSize + 56;
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(11, 800);
  ctx.fillText('BANS', x, banLabelY);

  if (bans.length === 0) {
    ctx.fillStyle = COLORS.faint;
    ctx.font = font(13, 400, 'italic');
    ctx.fillText('None', x + 48, banLabelY);
    return;
  }

  const miniSize = 42;
  const step = 172;
  bans.slice(0, 3).forEach((brawlerId, index) => {
    const brawler = brawlers[brawlerId];
    if (!brawler) return;

    const miniX = x + index * step;
    const miniY = banLabelY + 12;

    drawBrawlerToken(ctx, {
      x: miniX,
      y: miniY,
      size: miniSize,
      ring: `${COLORS.red}AA`,
      brawler,
      image: images.get(brawler.id) ?? null,
      ban: true,
    });

    ctx.fillStyle = COLORS.muted;
    ctx.font = font(12, 700);
    const label = truncateText(ctx, brawler.name, step - miniSize - 12);
    const labelX = miniX + miniSize + 10;
    const labelY = miniY + miniSize / 2 + 4;
    ctx.fillText(label, labelX, labelY);

    ctx.beginPath();
    ctx.strokeStyle = `${COLORS.red}AA`;
    ctx.lineWidth = 1.5;
    ctx.moveTo(labelX, labelY - 4);
    ctx.lineTo(labelX + ctx.measureText(label).width, labelY - 4);
    ctx.stroke();
  });
}

function drawGlobalBans(
  ctx: CanvasRenderingContext2D,
  draft: DraftState,
  brawlers: Record<number, BrawlerStaticMeta>,
  images: Map<number, HTMLImageElement | null>
): void {
  if (draft.globalBans.length === 0) return;

  const labelY = 505;
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(11, 800);
  ctx.fillText('GLOBAL MATCH BANS', 48, labelY);

  const miniSize = 34;
  draft.globalBans.slice(0, 2).forEach((brawlerId, index) => {
    const brawler = brawlers[brawlerId];
    if (!brawler) return;

    const x = 210 + index * 170;
    const y = labelY - 27;

    drawBrawlerToken(ctx, {
      x,
      y,
      size: miniSize,
      ring: 'rgba(168, 85, 247, 0.8)',
      brawler,
      image: images.get(brawler.id) ?? null,
      ban: true,
    });

    ctx.fillStyle = COLORS.muted;
    ctx.font = font(12, 700);
    ctx.fillText(truncateText(ctx, brawler.name, 110), x + miniSize + 9, y + miniSize / 2 + 4);
  });
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  input: DraftCardInput,
  generatedAt: Date,
  mapImage: HTMLImageElement | null,
  images: Map<number, HTMLImageElement | null>
): void {
  const width = DRAFT_CARD_WIDTH;
  const height = DRAFT_CARD_HEIGHT;

  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, COLORS.bgTop);
  background.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const blueGlow = ctx.createRadialGradient(-40, 10, 0, -40, 10, 330);
  blueGlow.addColorStop(0, 'rgba(59, 130, 246, 0.22)');
  blueGlow.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = blueGlow;
  ctx.fillRect(0, 0, width, height);

  const redGlow = ctx.createRadialGradient(width + 40, 10, 0, width + 40, 10, 330);
  redGlow.addColorStop(0, 'rgba(239, 68, 68, 0.2)');
  redGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = redGlow;
  ctx.fillRect(0, 0, width, height);

  const borderGradient = ctx.createLinearGradient(0, 0, width, 0);
  borderGradient.addColorStop(0, COLORS.blue);
  borderGradient.addColorStop(1, COLORS.red);
  ctx.fillStyle = borderGradient;
  ctx.fillRect(0, 0, width, 4);

  const date = generatedAt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  ctx.fillStyle = COLORS.text;
  ctx.font = font(30, 900);
  ctx.fillText('DRAFTDECK', 48, 52);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(10, 700);
  ctx.fillText('ZERO-COST DRAFT INTELLIGENCE', 48, 72);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.text;
  ctx.font = font(14, 800);
  ctx.fillText('DRAFT SUMMARY', width - 48, 50);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(12, 600);
  ctx.fillText(`${date} · ${FORMAT_LABELS[input.draft.format]}`, width - 48, 70);
  ctx.textAlign = 'left';

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, 96);
  ctx.lineTo(width - 48, 96);
  ctx.stroke();

  drawMapThumb(ctx, input.map, mapImage, 48, 118, 150, 84);

  ctx.fillStyle = COLORS.text;
  ctx.font = font(34, 800);
  ctx.fillText(truncateText(ctx, input.map.name, 440), 214, 150);

  ctx.fillStyle = COLORS.muted;
  ctx.font = font(13, 600);
  ctx.fillText(
    `${MODE_LABELS[input.map.mode]} · ${input.draft.rankTier} RANK · ${FORMAT_LABELS[input.draft.format]}`,
    214,
    174
  );

  drawAdvantage(ctx, input.winProbability, 706, 118, 446);

  const imagesForBans = images;
  drawTeamColumn(ctx, {
    x: 48,
    y: 214,
    width: 520,
    team: 'BLUE',
    picks: input.draft.bluePicks,
    bans: input.draft.blueBans,
    brawlers: input.brawlers,
    images: imagesForBans,
  });

  drawTeamColumn(ctx, {
    x: 632,
    y: 214,
    width: 520,
    team: 'RED',
    picks: input.draft.redPicks,
    bans: input.draft.redBans,
    brawlers: input.brawlers,
    images: imagesForBans,
  });

  drawGlobalBans(ctx, input.draft, input.brawlers, imagesForBans);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, 548);
  ctx.lineTo(width - 48, 548);
  ctx.stroke();

  ctx.fillStyle = COLORS.muted;
  ctx.font = font(12, 400);
  wrapText(ctx, DISCLAIMER, 48, 574, width - 96, 17, 2);

  ctx.fillStyle = COLORS.faint;
  ctx.font = font(10, 700);
  ctx.textAlign = 'right';
  ctx.fillText('DRAFTDECK · CLIENT-SIDE', width - 48, 614);
  ctx.textAlign = 'left';

  roundedRect(ctx, 6, 6, width - 12, height - 12, 18);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Renders the shareable 1200×630 PNG entirely in the browser. */
export async function renderDraftCard(input: DraftCardInput): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Draft card export requires a browser document.');
  }

  try {
    await document.fonts.ready;
  } catch {
    // Font readiness is best-effort; system fallbacks still render cleanly.
  }

  const canvas = document.createElement('canvas');
  canvas.width = DRAFT_CARD_WIDTH;
  canvas.height = DRAFT_CARD_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const generatedAt = input.generatedAt ?? new Date();
  const brawlerIds = Array.from(
    new Set([
      ...input.draft.bluePicks,
      ...input.draft.redPicks,
      ...input.draft.blueBans,
      ...input.draft.redBans,
      ...input.draft.globalBans,
    ])
  );

  const [mapImage, ...brawlerImages] = await Promise.all([
    loadImage(`https://cdn.brawlify.com/maps/regular/${input.map.id}.png`),
    ...brawlerIds.map((brawlerId) =>
      loadImage(`https://cdn.brawlify.com/brawlers/borders/${brawlerId}.png`)
    ),
  ]);

  const images = new Map<number, HTMLImageElement | null>();
  brawlerIds.forEach((brawlerId, index) => {
    images.set(brawlerId, brawlerImages[index] ?? null);
  });

  drawCard(ctx, input, generatedAt, mapImage ?? null, images);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });

  if (!blob) throw new Error('The browser could not encode the draft card PNG.');
  return blob;
}

/** Renders and downloads the draft card PNG without any external dependency. */
export async function downloadDraftCard(input: DraftCardInput): Promise<void> {
  const blob = await renderDraftCard(input);
  const objectUrl = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = getDraftCardFilename(input.map, input.generatedAt);
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
