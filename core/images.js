// Reads the pixel size of PNG, JPEG, GIF, WebP and SVG files from their first bytes.
// The builder writes these sizes into <img width height>, so the browser reserves the
// space before the picture arrives and the text doesn't jump down when it does.

/**
 * @param {Uint8Array|ArrayBuffer} bytes  the start of the file (the whole file is fine)
 * @returns {{ width: number, height: number } | null}
 */
export function imageSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const u16be = (i) => (b[i] << 8) | b[i + 1];
  const u16le = (i) => b[i] | (b[i + 1] << 8);
  const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ascii = (start, end) => String.fromCharCode(...b.subarray(start, end));
  const size = (width, height) => (width > 0 && height > 0 ? { width, height } : null);

  if (b.length < 12) return null;

  // PNG: signature, then the IHDR chunk with width and height.
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return size(u32be(16), u32be(20));

  // GIF: "GIF87a" or "GIF89a", then width and height.
  if (ascii(0, 3) === 'GIF') return size(u16le(6), u16le(8));

  // JPEG: walk the segments until a "start of frame" marker.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 8 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return size(u16be(i + 7), u16be(i + 5));
      i += 2 + u16be(i + 2);
    }
    return null;
  }

  // WebP: three flavours (lossy, lossless, extended).
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    const chunk = ascii(12, 16);
    if (chunk === 'VP8 ') return size(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    if (chunk === 'VP8L') {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (chunk === 'VP8X') return size(u24le(24) + 1, u24le(27) + 1);
    return null;
  }

  // SVG: width/height attributes, or else the viewBox.
  const text = new TextDecoder().decode(b.subarray(0, 4096));
  const svg = text.match(/<svg\b[^>]*>/i);
  if (svg) {
    const attr = (name) => (svg[0].match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, 'i')) || [])[1] || '';
    const w = attr('width');
    const h = attr('height');
    if (/^[\d.]+(px)?$/.test(w) && /^[\d.]+(px)?$/.test(h)) return size(Math.round(parseFloat(w)), Math.round(parseFloat(h)));
    const box = attr('viewBox').split(/[\s,]+/).map(Number);
    if (box.length === 4) return size(Math.round(box[2]), Math.round(box[3]));
  }
  return null;
}

/** Adds width and height to every <img> whose src has a known size and that has no width yet. */
export function addImageSizes(html, sizes) {
  if (!sizes || !Object.keys(sizes).length) return html;
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    if (/\swidth\s*=/i.test(tag)) return tag;
    const src = (tag.match(/\ssrc\s*=\s*"([^"]*)"/i) || [])[1];
    const known = src && (sizes[src] || sizes[safeDecode(src)]);
    return known ? tag.replace(/^<img\b/i, `<img width="${known.width}" height="${known.height}"`) : tag;
  });
}

function safeDecode(url) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
