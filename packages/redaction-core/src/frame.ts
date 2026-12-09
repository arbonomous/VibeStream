import { scrubText, type ScrubOptions } from './scrub.js';

/**
 * Frame pipeline model. The desktop engine OCRs each captured frame into
 * word boxes; any box whose text contains a secret is fully masked with an
 * opaque rectangle BEFORE the frame is encoded for WebRTC. Masking the whole
 * word box (not the span) is deliberate: partial-word masks leak characters.
 */
export interface TextBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RedactionBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rule: string;
}

/** Return the opaque rectangles to draw over a frame's OCR boxes. */
export function findFrameRedactions(boxes: TextBox[], options: ScrubOptions = {}): RedactionBox[] {
  const out: RedactionBox[] = [];
  for (const box of boxes) {
    const { redactions } = scrubText(box.text, options);
    for (const r of redactions) {
      out.push({ x: box.x, y: box.y, width: box.width, height: box.height, rule: r.rule });
    }
  }
  return out;
}
