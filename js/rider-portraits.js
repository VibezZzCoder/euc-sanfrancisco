// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// Rider portraits for the picker: EUC Thrills' own rider-chooser drawings, from the generated element data in
// js/euc/ui/riderPortraits.js. The picker imports this module (and the data with it) the first time it opens; nothing
// of it is loaded at start-up, on the title or while riding. Memory stays small on phones: each drawing is built once
// per entry with createElementNS (nothing parsed), the profile keeps one drawing at a time, and the three riders' own
// supplied marks (PNG pixels in the existing reviewed logo modules) are decoded once from their bytes, reduced to at
// most MARK_WIDTH pixels wide with the full-size pixels released, then painted on small canvases laid over the marks'
// rectangles, whole and centred at the artwork's own aspect (the original's preserveAspectRatio "xMidYMid meet").
// No data: or blob: image is ever loaded. Portraits are decorative (aria-hidden); the rider's name stays the label.
// Participant rights: NOTICE-EUC-THRILLS.md / FORK_GUIDE.md.
const SVG_NS = 'http://www.w3.org/2000/svg';
const MARK_WIDTH = 256;

export function createRiderPortraits({ load = () => import('./euc/ui/riderPortraits.js'), decode = decodePng,
  pixelRatio = () => globalThis.devicePixelRatio || 1 } = {}) {
  let data = null, pending = null;
  const marks = new Map(); // rider id -> reduced { source, width, height }; null when that mark could not be decoded
  const decodes = new Map(); // rider id -> the single decode promise
  const canvases = new Set(); // mark canvases of the portraits currently shown
  const counts = { builds: 0, paints: 0, markFailures: 0 };

  const ready = () => (pending ??= load().then(module => { data = module; return true; }, error => {
    console.warn('Rider portraits are unavailable; the picker works without them.', error);
    return false;
  }));

  function build(id) {
    const rows = data?.PORTRAITS?.[id];
    if (!rows) return null;
    const box = document.createElement('span');
    box.className = 'rider-portrait';
    box.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', data.PORTRAIT_VIEWBOX);
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');
    const append = (parent, list) => {
      for (const [tag, attributes, children] of list) {
        if (tag === 'mark') continue; // the mark canvas below covers the same rectangle
        const node = document.createElementNS(SVG_NS, tag);
        for (const name of Object.keys(attributes)) node.setAttribute(name, attributes[name]);
        parent.append(node);
        if (children) append(node, children);
      }
    };
    append(svg, rows);
    box.append(svg);
    const rect = data.MARKS?.[id];
    if (rect) {
      const [left, top, width, height] = data.PORTRAIT_VIEWBOX.split(' ').map(Number);
      const canvas = document.createElement('canvas');
      canvas.className = 'rider-portrait-mark';
      canvas.dataset.mark = id;
      canvas.width = canvas.height = 0;
      // Percent of the drawing, through the style object (the page's policy allows no style attributes).
      canvas.style.left = `${(rect.x - left) / width * 100}%`;
      canvas.style.top = `${(rect.y - top) / height * 100}%`;
      canvas.style.width = `${rect.width / width * 100}%`;
      canvas.style.height = `${rect.height / height * 100}%`;
      box.append(canvas);
      canvases.add(canvas);
      decodeMark(id).then(() => paint(canvas));
    }
    counts.builds++;
    return box;
  }

  // A portrait the picker no longer shows gives up its canvas pixels.
  function release(box) {
    for (const canvas of box?.querySelectorAll?.('canvas') ?? []) {
      canvases.delete(canvas);
      canvas.width = canvas.height = 0;
    }
  }

  function decodeMark(id) {
    if (!decodes.has(id)) decodes.set(id, (async () => {
      try {
        const image = await data.MARK_IMAGES[id]();
        marks.set(id, reduce(await decode(base64Bytes(image.base64))));
      } catch (error) {
        marks.set(id, null); counts.markFailures++;
        console.warn(`Rider mark unavailable: ${id}`, error);
      }
    })());
    return decodes.get(id);
  }

  // Layout is read here only: on first paint and on resize while the picker is open.
  function paint(canvas) {
    const mark = marks.get(canvas.dataset.mark);
    if (!mark || !canvas.isConnected || !canvases.has(canvas)) return;
    const box = canvas.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const ratio = pixelRatio(), w = Math.max(1, Math.round(box.width * ratio)), h = Math.max(1, Math.round(box.height * ratio));
    if (canvas.width === w && canvas.height === h && canvas.dataset.painted === 'true') return;
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const scale = Math.min(w / mark.width, h / mark.height), dw = mark.width * scale, dh = mark.height * scale;
    g.drawImage(mark.source, (w - dw) / 2, (h - dh) / 2, dw, dh);
    canvas.dataset.painted = 'true';
    counts.paints++;
  }

  const repaint = () => { for (const canvas of canvases) paint(canvas); };

  return {
    ready, build, release, repaint,
    get loaded() { return !!data; },
    // Decoded mark sources plus the shown mark canvases, in bytes of RGBA pixels (a measurement aid).
    get stats() {
      let markBytes = 0;
      for (const canvas of canvases) markBytes += canvas.width * canvas.height * 4;
      for (const mark of marks.values()) if (mark) markBytes += mark.width * mark.height * 4;
      return { ...counts, marks: [...marks.values()].filter(Boolean).length, canvases: canvases.size, markBytes };
    },
  };
}

export function base64Bytes(text) {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// PNG bytes to an image drawImage accepts: the browser's decoder straight from the bytes, else the generated decoder.
export async function decodePng(bytes) {
  if (typeof createImageBitmap === 'function' && typeof Blob === 'function') {
    try {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() };
    } catch { /* fall through to the generated decoder */ }
  }
  const { decodePng: decodeBytes } = await import('./euc/render/pngDecode.js');
  const { width, height, rgba } = decodeBytes(bytes);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
  return { source: canvas, width, height, release: () => { canvas.width = canvas.height = 0; } };
}

// At most MARK_WIDTH wide, reached in halving steps (smooth), then the full-size image is released.
function reduce(decoded) {
  let { source, width, height } = decoded;
  if (width <= MARK_WIDTH) return { source, width, height };
  while (width > MARK_WIDTH) {
    const w = Math.max(MARK_WIDTH, Math.round(width / 2)), h = Math.max(1, Math.round(height * w / width));
    const step = document.createElement('canvas');
    step.width = w; step.height = h;
    const g = step.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, w, h);
    if (source !== decoded.source) source.width = source.height = 0;
    source = step; width = w; height = h;
  }
  decoded.release?.();
  return { source, width, height };
}
