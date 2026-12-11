/** Presentation only. Never sent to a model or engine. Shared with Studio. */
export type Material = 'glass' | 'solid';

export function materialChoice(value: unknown): Material {
  return value === 'solid' ? 'solid' : 'glass';
}

export function applyMaterial(value: Material): void {
  document.documentElement.dataset.material = value;
}

export function readMaterial(key: string): Material {
  try { return materialChoice(localStorage.getItem(key)); }
  catch { return 'glass'; }
}

export function saveMaterial(value: Material, key: string): void {
  applyMaterial(value);
  try { localStorage.setItem(key, value); } catch { /* Private window. */ }
}
