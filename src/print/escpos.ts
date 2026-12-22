import type { ReceiptNode } from './templates';

/** Minimal ESC/POS command set for 58mm and 80mm thermal printers. */

const ESC = 0x1b;
const GS = 0x1d;

function ascii(text: string): number[] {
  // Thermal printers are usually code page 437; replace unsupported glyphs.
  const clean = text
    .replace(/₹/g, 'Rs.')
    .replace(/[×]/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\n]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) bytes.push(clean.charCodeAt(i) & 0xff);
  return bytes;
}

export function buildEscPos(nodes: ReceiptNode[], paperWidth: 58 | 80): Uint8Array {
  const bytes: number[] = [];
  bytes.push(ESC, 0x40); // init
  bytes.push(ESC, 0x61, 0x01); // center
  // Dark print. Cheap thermal printers print a light, grey receipt with one
  // pass. Double strike prints every line twice and bold doubles the dots, so
  // the bill stays black.
  bytes.push(ESC, 0x45, 0x01); // bold on
  bytes.push(ESC, 0x47, 0x01); // double strike on
  for (const node of nodes) {
    writeNode(node, bytes, paperWidth);
  }
  bytes.push(ESC, 0x47, 0x00); // double strike off
  bytes.push(0x0a, 0x0a, 0x0a);
  bytes.push(GS, 0x56, 0x00); // full cut
  return Uint8Array.from(bytes);
}

function writeNode(node: ReceiptNode, bytes: number[], paperWidth: 58 | 80): void {
  const center = () => bytes.push(ESC, 0x61, 0x01);
  const left = () => bytes.push(ESC, 0x61, 0x00);
  const boldOn = () => bytes.push(ESC, 0x45, 0x01);
  // Bold stays on for every line. Turning it off made the print look light.
  const boldOff = () => bytes.push(ESC, 0x45, 0x01);
  const doubleStrike = (on: boolean) => bytes.push(ESC, 0x47, on ? 0x01 : 0x00);
  const doubleOn = () => bytes.push(GS, 0x21, 0x11);
  const doubleOff = () => bytes.push(GS, 0x21, 0x00);
  // Tall text keeps a long name on one line.
  const tallOn = () => bytes.push(GS, 0x21, 0x01);
  const line = (text: string) => bytes.push(...ascii(text), 0x0a);
  const width = paperWidth === 80 ? 48 : 32;

  switch (node.type) {
    case 'brand': {
      center();
      boldOn();
      const text = (node.text ?? 'FRYZ').trim() || 'FRYZ';
      // Big and bold. A short name prints at double width and height, a long
      // name at double height only, so it still fits the paper.
      const wide = text.length <= Math.floor(width / 2);
      if (wide) doubleOn();
      else tallOn();
      line(text);
      doubleOff();
      boldOff();
      break;
    }
    case 'text':
      if (node.align === 'center') center();
      else left();
      if (node.emphasis === 'bold' || node.emphasis === 'big' || node.emphasis === 'huge') boldOn();
      if (node.emphasis === 'huge') doubleOn();
      else if (node.emphasis === 'big') tallOn();
      line(node.text);
      if (node.emphasis === 'huge' || node.emphasis === 'big') doubleOff();
      if (node.emphasis === 'bold' || node.emphasis === 'big' || node.emphasis === 'huge') boldOff();
      break;
    case 'row': {
      left();
      if (node.bold) boldOn();
      const space = Math.max(1, width - node.left.length - node.right.length);
      line(`${node.left}${' '.repeat(space)}${node.right}`);
      if (node.bold) boldOff();
      break;
    }
    case 'divider':
      left();
      line('-'.repeat(width));
      break;
    case 'space':
      line('');
      break;
    case 'ornament':
      center();
      line('*  *  *');
      break;
    case 'note':
      left();
      line(node.text);
      break;
    case 'qr':
      // ESC/POS QR: model 2, size 6, error correction M.
      // Graphics do not need double strike. Turn it off so the QR stays sharp.
      doubleStrike(false);
      center();
      bytes.push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
      bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06);
      bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
      const data = ascii(node.value);
      const len = data.length + 3;
      bytes.push(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30);
      bytes.push(...data);
      bytes.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30, 0x0a);
      doubleStrike(true);
      if (node.caption) line(node.caption);
      break;
  }
}
