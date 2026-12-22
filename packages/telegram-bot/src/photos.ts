/**
 * Photo reordering, shared by the draft card (before generation) and /photos on an open PR.
 * The page's main photo is simply the first one, so "make main" moves a photo to the front.
 *
 * The dentist sees the photos numbered 1..N as they were shown (`shown`); buttons and typed orders use
 * those numbers. Edits change `working`, which is compared by identity, so the numbers stay valid
 * after earlier edits in the same session.
 */

export type PhotoEditState = {
  /** 'draft': photos of the page being prepared (saved at once). 'pr': photos of an open PR (sent on Apply). */
  target: 'draft' | 'pr';
  /** Photo ids in the order they were shown: Telegram file ids (draft) or image file names (pr). */
  shown: string[];
  /** Current order after the edits so far; the first is the main photo. */
  working: string[];
  /** For 'pr': the PR's page slug and branch. */
  slug?: string;
  branch?: string;
};

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function toLatinDigits(text: string): string {
  return text.replace(/[۰-۹٠-٩]/g, (digit) => {
    const persian = PERSIAN_DIGITS.indexOf(digit);
    return String(persian >= 0 ? persian : ARABIC_DIGITS.indexOf(digit));
  });
}

/** True for a message like "3 1 2", "3,1,2" or "۳ ۱ ۲": an order, not page text. */
export function looksLikePhotoOrder(text: string): boolean {
  return /^[\s\d۰-۹٠-٩,،\-]+$/.test(text.trim()) && /[\d۰-۹٠-٩]/.test(text);
}

function label(state: PhotoEditState, id: string): number {
  return state.shown.indexOf(id) + 1;
}

/** "⭐3 · 1 · 2", plus the removed ones, as the dentist numbered them. */
export function describePhotoOrder(state: PhotoEditState): string {
  const order = state.working.map((id, index) => `${index === 0 ? '⭐' : ''}${label(state, id)}`).join(' · ');
  const removed = state.shown.filter((id) => !state.working.includes(id)).map((id) => label(state, id));
  return removed.length ? `${order}  (removed: ${removed.join(', ')})` : order;
}

export type PhotoEditResult = { state?: PhotoEditState; error?: string };

function photoAt(state: PhotoEditState, number: number): { id?: string; error?: string } {
  const id = state.shown[number - 1];
  if (!id) return { error: `There is no photo ${number}.` };
  if (!state.working.includes(id)) return { error: `Photo ${number} was already removed.` };
  return { id };
}

export function makeMainPhoto(state: PhotoEditState, number: number): PhotoEditResult {
  const { id, error } = photoAt(state, number);
  if (!id) return { error };
  return { state: { ...state, working: [id, ...state.working.filter((other) => other !== id)] } };
}

export function removePhoto(state: PhotoEditState, number: number): PhotoEditResult {
  const { id, error } = photoAt(state, number);
  if (!id) return { error };
  if (state.working.length === 1) return { error: 'A page needs at least one photo, so the last one cannot be removed.' };
  return { state: { ...state, working: state.working.filter((other) => other !== id) } };
}

/** Applies a typed order such as "3 1 2"; it must list every photo still on the page, once. */
export function setPhotoOrder(state: PhotoEditState, text: string): PhotoEditResult {
  const numbers = toLatinDigits(text).split(/[\s,،\-]+/).filter(Boolean).map(Number);
  const ids: string[] = [];
  for (const number of numbers) {
    const { id, error } = photoAt(state, number);
    if (!id) return { error };
    if (ids.includes(id)) return { error: `Photo ${number} is listed twice.` };
    ids.push(id);
  }
  if (ids.length !== state.working.length) {
    const missing = state.working.filter((id) => !ids.includes(id)).map((id) => label(state, id));
    return { error: `Please list every photo once. Missing: ${missing.join(', ')}.` };
  }
  return { state: { ...state, working: ids } };
}

export function photoOrderChanged(state: PhotoEditState): boolean {
  return state.working.join('\n') !== state.shown.join('\n');
}
