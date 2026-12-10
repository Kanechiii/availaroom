// Normalize the SDK's SVG QR result to an image-only data URI. Never insert
// raw markup, log a secret, or request an external QR service.
export function authenticatorQrImage(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.length || value.length > 65536) return;
  const prefix = /^data:image\/svg\+xml(?:;(?:utf-?8|charset=utf-8|base64))?,/i.exec(value);
  if (prefix?.[0].toLowerCase().includes(";base64,")) {
    const body = value.slice(prefix[0].length);
    return /^[A-Za-z0-9+/]+={0,2}$/.test(body) ? "data:image/svg+xml;base64," + body : undefined;
  }
  let svg = (prefix ? value.slice(prefix[0].length) : value).trim();
  if (prefix && svg.startsWith("%")) {
    try { svg = decodeURIComponent(svg).trim(); } catch { return; }
  }
  if (!/^(?:<\?xml[^>]*\?>\s*)?<svg(?:\s|>)/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) return;
  try { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }
  catch { return; }
}
