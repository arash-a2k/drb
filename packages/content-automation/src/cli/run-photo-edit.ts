#!/usr/bin/env node

/**
 * Reorders or removes the photos of an existing generated page, with no AI call.
 * The first photo is the page's main (hero) image, so "make this the main photo" moves it to the front.
 *
 *   --slug dental-services --action main:dental-services-03-photo-03.webp
 *   --slug dental-services --action remove:dental-services-02-photo-02.webp
 *   --slug dental-services --action order:<file>,<file>,...   (every current photo, once)
 *   --slug dental-services --action set:<file>,<file>,...     (the photos to keep, in order; the rest are removed)
 *
 * Photos are named by file, not by position, so several edits sent in a row apply correctly
 * even when an earlier one already changed the order.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { repoRoot } from '../shared/paths.ts';
import type { PageDraft } from '../shared/types.ts';
import { generatePage, validateDraft } from '../create-page.ts';
import { canonicalPathFor, findExistingDraft, writeReviseResult, type ReviseResult } from './run-revise-page.ts';

export type PhotoAction =
  | { kind: 'main'; file: string }
  | { kind: 'remove'; file: string }
  | { kind: 'order'; files: string[] }
  | { kind: 'set'; files: string[] };

type DraftImage = PageDraft['images'][number];

const FILE_NAME = /^[a-z0-9][a-z0-9._-]*\.(webp|jpe?g|png)$/;

export function photoFileName(image: Pick<DraftImage, 'src'>): string {
  return path.posix.basename(image.src);
}

export function parsePhotoAction(value: string): PhotoAction {
  const separator = value.indexOf(':');
  const kind = separator > 0 ? value.slice(0, separator) : '';
  const rest = separator > 0 ? value.slice(separator + 1).trim() : '';
  const checkName = (file: string) => {
    if (!FILE_NAME.test(file)) throw new Error(`Invalid photo file name: "${file}"`);
    return file;
  };
  if (kind === 'main' || kind === 'remove') return { kind, file: checkName(rest) };
  if (kind === 'order' || kind === 'set') {
    const files = rest.split(',').map((file) => file.trim()).filter(Boolean).map(checkName);
    if (!files.length) throw new Error('order needs at least one photo');
    return { kind, files };
  }
  throw new Error(`Unknown photo action "${value}": use main:<file>, remove:<file>, order:<file>,... or set:<file>,...`);
}

/** Returns the images in their new order, and the ones removed. Throws with a message for the dentist. */
export function applyPhotoAction(images: DraftImage[], action: PhotoAction): { images: DraftImage[]; removed: DraftImage[] } {
  const byName = new Map(images.map((image) => [photoFileName(image), image]));
  const find = (file: string) => {
    const image = byName.get(file);
    if (!image) throw new Error(`The page has no photo "${file}"; it may already have been removed. Send /photos to see the current photos.`);
    return image;
  };

  if (action.kind === 'main') {
    const image = find(action.file);
    return { images: [image, ...images.filter((other) => other !== image)], removed: [] };
  }
  if (action.kind === 'remove') {
    const image = find(action.file);
    if (images.length === 1) throw new Error('A page needs at least one photo, so the last photo cannot be removed.');
    return { images: images.filter((other) => other !== image), removed: [image] };
  }
  const ordered = action.files.map(find);
  if (new Set(ordered).size !== ordered.length) throw new Error('Each photo may appear only once in the new order.');
  if (action.kind === 'set') {
    return { images: ordered, removed: images.filter((image) => !ordered.includes(image)) };
  }
  if (ordered.length !== images.length) {
    throw new Error('The new order must list every current photo exactly once. Send /photos to see the current photos.');
  }
  return { images: ordered, removed: [] };
}

/** Shown in the Telegram message after the preview is rebuilt. */
function describe(action: PhotoAction, images: DraftImage[]): string {
  if (action.kind === 'main') return 'The main photo was changed. Send /photos to see the new order.';
  if (action.kind === 'remove') return `One photo was removed; the page now has ${images.length}. Send /photos to see them.`;
  if (action.kind === 'set') return `The photos were updated; the page now has ${images.length}. Send /photos to see them.`;
  return 'The photos were reordered. Send /photos to see the new order.';
}

export function runPhotoEdit(options: { slug: string; action: string }): ReviseResult {
  const action = parsePhotoAction(options.action);
  const { draftPath, draft } = findExistingDraft(options.slug);
  const { images, removed } = applyPhotoAction(draft.images || [], action);

  // The main image is the first photo; an explicit heroImage would override that, so it is cleared.
  const content = Object.fromEntries(
    Object.entries(draft.content).map(([lang, value]) => {
      const { heroImage: _ignored, ...rest } = value;
      return [lang, rest];
    }),
  ) as PageDraft['content'];
  const updatedDraft: PageDraft = { ...draft, content, images };
  validateDraft(updatedDraft, options.slug);

  for (const image of removed) {
    // Only files the pipeline generated for this page may be deleted.
    const relative = image.sourcePath || image.src.replace(/^\//, '');
    const generatedDir = `assets/images/generated/${options.slug}/`;
    if (relative.startsWith(generatedDir) && !relative.includes('..')) {
      fs.rmSync(path.join(repoRoot, relative), { force: true });
    }
  }

  fs.writeFileSync(draftPath, `${JSON.stringify(updatedDraft, null, 2)}\n`);
  const updatedFiles = generatePage(updatedDraft);
  updatedFiles.push(draftPath);

  const result: ReviseResult = {
    slug: options.slug,
    canonicalPath: canonicalPathFor(updatedDraft),
    updatedFiles,
    changeSummary: describe(action, images),
    seoTitle: updatedDraft.content.fa.seoTitle,
    seoTitleNote: '',
  };
  writeReviseResult(result);
  return result;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  const argv = process.argv.slice(2);
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] || '' : '';
  };
  try {
    console.log(JSON.stringify(runPhotoEdit({ slug: value('--slug'), action: value('--action') }), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
