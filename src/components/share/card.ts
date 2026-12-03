export interface CardRow {
  name: string;
  /** Short grey line under the name: "WR · DAL · 24y" or "Draft pick". */
  meta: string;
  value: number;
}

export interface CardData {
  partner: string;
  give: CardRow[];
  get: CardRow[];
  /** Market value you receive compared with what you give, in percent. */
  deltaPct: number;
  /** Short badge text such as "BUY LOW / SELL HIGH". */
  kind: string;
}

export const CARD = {
  w: 320,
  header: 24,
  pad: 10,
  label: 16,
  row: 24,
  gap: 6,
  footer: 30,
  colors: {
    ink: '#14121f',
    navy: '#1d2b53',
    paper: '#fff1e8',
    yellow: '#ffec27',
    red: '#d6003f',
    green: '#0b8a3c',
    grass: '#0f9d4b',
    grassDark: '#0b8a3c',
    mute: '#6b6578',
  },
};

/** Total logical height, so the canvas can be sized before drawing. */
export function cardHeight(d: CardData): number {
  const block = (n: number) => CARD.label + n * CARD.row + CARD.gap;
  return CARD.header + CARD.pad + block(d.give.length) + block(d.get.length) + CARD.footer + CARD.pad;
}

/** Shortens text with "..." until it fits, using whatever measuring function the caller has. */
export function fitText(measure: (s: string) => number, text: string, maxW: number): string {
  if (measure(text) <= maxW) return text;
  let s = text;
  while (s.length > 1 && measure(`${s}...`) > maxW) s = s.slice(0, -1);
  return `${s.trimEnd()}...`;
}

export const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;

export function drawTradeCard(canvas: HTMLCanvasElement, d: CardData, scale = 3): void {
  const H = cardHeight(d);
  canvas.width = CARD.w * scale;
  canvas.height = H * scale;
  const c = canvas.getContext('2d');
  if (!c) return;
  const k = CARD.colors;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.imageSmoothingEnabled = false;

  // Field with mowing stripes.
  for (let x = 0; x < CARD.w; x += 20) {
    c.fillStyle = (x / 20) % 2 === 0 ? k.grass : k.grassDark;
    c.fillRect(x, 0, 20, H);
  }

  // Header.
  c.fillStyle = k.navy;
  c.fillRect(0, 0, CARD.w, CARD.header);
  c.textBaseline = 'alphabetic';
  c.fillStyle = k.yellow;
  c.font = '8px "Press Start 2P", monospace';
  c.fillText('TRADE', 10, 16);
  c.fillStyle = k.paper;
  c.fillText('EDGE', 10 + c.measureText('TRADE').width, 16);
  c.textAlign = 'right';
  c.fillStyle = k.yellow;
  c.fillText(d.kind.toUpperCase(), CARD.w - 10, 16);
  c.textAlign = 'left';

  // Paper panel with a hard shadow.
  const px = 8;
  const py = CARD.header + 6;
  const pw = CARD.w - 16;
  const ph = H - py - 8;
  c.fillStyle = k.ink;
  c.fillRect(px + 3, py + 3, pw, ph);
  c.fillRect(px - 2, py - 2, pw + 4, ph + 4);
  c.fillStyle = k.paper;
  c.fillRect(px, py, pw, ph);

  let y = py + 6;
  const section = (label: string, color: string, rows: CardRow[]) => {
    c.fillStyle = color;
    c.font = '7px "Press Start 2P", monospace';
    c.fillText(label, px + 8, y + 9);
    y += CARD.label;
    for (const r of rows) {
      c.font = '16px VT323, monospace';
      const valueText = r.value ? String(r.value) : '-';
      const valueW = c.measureText(valueText).width;
      c.fillStyle = k.ink;
      c.fillText(fitText((s) => c.measureText(s).width, r.name, pw - 24 - valueW), px + 8, y + 11);
      c.textAlign = 'right';
      c.fillText(valueText, px + pw - 8, y + 11);
      c.textAlign = 'left';
      c.font = '12px VT323, monospace';
      c.fillStyle = k.mute;
      c.fillText(fitText((s) => c.measureText(s).width, r.meta, pw - 24), px + 8, y + 21);
      y += CARD.row;
    }
    y += CARD.gap;
  };
  section('I GIVE', k.red, d.give);
  section('I GET', k.green, d.get);

  // Footer band inside the panel.
  c.fillStyle = k.navy;
  c.fillRect(px, py + ph - CARD.footer + 2, pw, CARD.footer - 2);
  c.fillStyle = d.deltaPct >= 0 ? k.yellow : '#ff77a8';
  c.font = '7px "Press Start 2P", monospace';
  c.fillText(`MARKET ${signed(d.deltaPct)}`, px + 8, py + ph - 14);
  c.fillStyle = k.paper;
  c.font = '14px VT323, monospace';
  c.fillText(fitText((s) => c.measureText(s).width, `with ${d.partner}`, pw - 16), px + 8, py + ph - 4);
}
