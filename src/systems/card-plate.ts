/* The wave plate every Onyx card opens with: soft bands of blue over graphite,
   drawn rather than loaded so the plate carries our own colour and no artwork
   from anywhere else. */

type Ctx = any;

interface Band {
  /** vertical centre of the band, 0..1 of the plate height */
  at: number;
  /** how far the band bulges, 0..1 */
  bend: number;
  alpha: number;
  color: string;
}

const BANDS: Band[] = [
  { at: 0.18, bend: 0.34, alpha: 0.55, color: '#1b3f74' },
  { at: 0.38, bend: -0.28, alpha: 0.5, color: '#23528f' },
  { at: 0.56, bend: 0.3, alpha: 0.45, color: '#1d4478' },
  { at: 0.74, bend: -0.24, alpha: 0.55, color: '#15335c' },
  { at: 0.9, bend: 0.22, alpha: 0.65, color: '#0e2440' },
];

export function drawWavePlate(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  const base = ctx.createLinearGradient(x, y, x + w, y + h);
  base.addColorStop(0, '#0d1626');
  base.addColorStop(0.55, '#132a4a');
  base.addColorStop(1, '#0a111d');
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);

  for (const band of BANDS) {
    const cy = y + h * band.at;
    ctx.beginPath();
    ctx.moveTo(x, cy + h * 0.12);
    ctx.bezierCurveTo(
      x + w * 0.25,
      cy - h * band.bend,
      x + w * 0.65,
      cy + h * band.bend * 0.7,
      x + w,
      cy - h * 0.05,
    );
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = band.color;
    ctx.globalAlpha = band.alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // a light pass along the top edge so the plate reads as glass, not flat fill
  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.5);
  sheen.addColorStop(0, 'rgba(160,200,255,0.16)');
  sheen.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h * 0.5);
}
