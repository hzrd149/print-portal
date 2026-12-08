// SVG decoration assets as shapes for the renderers. Pure: the scene reads a
// letter's SVG assets through here, never as markup. Every read goes through
// svg-import.ts again, since a stored draft may have been tampered with.
import { SVG_MIME, type Asset } from './model.ts';
import { importSvg, type Vector } from './svg-import.ts';

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(data: string): string {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const VECTORS = new Map<string, { data: string; vector: Vector | null }>();

/** An SVG asset's shapes, parsed once per asset; null when it cannot be read. */
export function assetVector(asset: Asset): Vector | null {
  if (asset.mime !== SVG_MIME) return null;
  const hit = VECTORS.get(asset.id);
  if (hit && hit.data === asset.data) return hit.vector;
  let vector: Vector | null = null;
  try {
    vector = importSvg(base64ToUtf8(asset.data));
  } catch {
    vector = null;
  }
  if (VECTORS.size > 200) VECTORS.clear();
  VECTORS.set(asset.id, { data: asset.data, vector });
  return vector;
}
