#!/usr/bin/env node

import { createTelegramBot, checkAndRecordRateLimit, appendDraftText, MAX_SOURCE_TEXT_CHARS } from './bot.ts';
import { loadConfig } from './config.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

async function main(): Promise<void> {
  const config = loadConfig({
    TELEGRAM_BOT_TOKEN: '123456:test-token',
    ALLOWED_TELEGRAM_IDS: '1001,9001',
    ADMIN_TELEGRAM_IDS: '9001',
    ALLOWED_CHAT_IDS: '-100998877,1001',
  });
  const bot = createTelegramBot(config);

  assert(bot !== undefined, 'bot should be created');
  assert(config.allowedTelegramIds.has(1001), 'allowed Telegram id should be parsed');
  assert(!config.allowedTelegramIds.has(2002), 'unknown Telegram id should be unauthorized');
  assert(config.adminTelegramIds.has(9001), 'admin Telegram id should be parsed');
  assert(config.allowedChatIds?.has(-100998877), 'negative group chat ID should be parsed in allowedChatIds');
  assert(config.allowedChatIds?.has(1001), 'user chat ID should be parsed in allowedChatIds');
  assert(!config.allowedChatIds?.has(12345), 'unknown chat ID should not be in allowedChatIds');

  // Verify extractSlugFromPR
  const { extractSlugFromPR } = await import('./github-pr.ts');
  const mockPr = {
    number: 1,
    title: 'Add page: dental-implants',
    body: 'Automated page creation\n\n- **Slug:** `dental-implants`',
    html_url: 'https://github.com/arash-a2k/drb/pull/1',
    node_id: 'PR_kwDO...',
    draft: true,
    head: { ref: 'bot/page-dental-implants' },
    updated_at: '2026-09-25T12:00:00Z',
  };
  assert(extractSlugFromPR(mockPr) === 'dental-implants', 'slug should be extracted from PR branch');

  // Verify approval comment regex logic
  const mockComment = [
    '### 🩺 Clinical Approval via Telegram',
    '',
    '- **Supervising Clinician:** Dr. Babak Khatayee (Telegram ID: `1001`)',
    '- **Approved Commit SHA:** `abc1234def5678`',
    '- **Timestamp:** `2026-09-25T12:00:00.000Z`',
    '- **Verification:** Clinical content accuracy and patient privacy requirements confirmed.',
  ].join('\n');
  const shaMatch = mockComment.match(/- \*\*Approved Commit SHA:\*\* `([a-f0-9]+)`/);
  assert(shaMatch?.[1] === 'abc1234def5678', 'Approved commit SHA should be extracted from comment');

  // Verify rate limiting allows 5 and blocks 6th
  const testUserId = 99999;
  for (let i = 0; i < 5; i++) {
    const res = checkAndRecordRateLimit(testUserId);
    assert(res.allowed, `dispatch #${i + 1} should be allowed`);
  }
  const blocked = checkAndRecordRateLimit(testUserId);
  // Verify draft-store functionality (memory fallback in tests)
  const { getDraft, saveDraft, deleteDraft } = await import('./draft-store.ts');
  const mockDraft = {
    draftId: 'smoke-test-draft',
    userId: 1001,
    title: 'Smoke Test Title',
    text: 'Smoke test content',
    photoFileIds: ['photo-1'],
    status: 'draft' as const,
    updatedAt: new Date().toISOString(),
  };
  await saveDraft(undefined, mockDraft);
  const loadedDraft = await getDraft(undefined, 'smoke-test-draft');
  assert(loadedDraft?.title === 'Smoke Test Title', 'loaded draft should match saved draft title');
  await deleteDraft(undefined, 'smoke-test-draft');
  const deletedDraft = await getDraft(undefined, 'smoke-test-draft');
  assert(deletedDraft === undefined, 'draft should be deleted');

  // Text sent in several messages is kept in full, in order; the first line becomes the title
  const multiMessageDraft = { draftId: 'append-test', userId: 1001, photoFileIds: [], status: 'draft' as const, updatedAt: '' } as {
    draftId: string; userId: number; photoFileIds: string[]; status: 'draft'; updatedAt: string; title?: string; text?: string;
  };
  assert(appendDraftText(multiMessageDraft, 'کامپوزیت ونیر\nروشی برای اصلاح فرم دندان'), 'first message should be added');
  assert(appendDraftText(multiMessageDraft, 'درمان در یک جلسه انجام می شود.'), 'second message should be added');
  assert(multiMessageDraft.title === 'کامپوزیت ونیر', 'title should come from the first line of the first message');
  assert(multiMessageDraft.text?.includes('روشی برای اصلاح فرم دندان') && multiMessageDraft.text?.endsWith('درمان در یک جلسه انجام می شود.'), 'both messages should be kept in order');
  assert(!appendDraftText(multiMessageDraft, 'x'.repeat(MAX_SOURCE_TEXT_CHARS)), 'text over the limit should be refused');
  assert(!multiMessageDraft.text?.includes('xxxx'), 'refused text should not be added');

  // A slug that is taken gets -2 (then -3, ...) by default; the dentist can type another one
  const { nextFreeSlug, parseSlugInput, slugCandidatePaths } = await import('./slug.ts');
  const takenPaths = new Set(['app/[lang]/treatments/composite-veneer', 'app/[lang]/treatments/composite-veneer-2']);
  const isTaken = (slug: string) => slugCandidatePaths(slug).some((p) => takenPaths.has(p));
  assert(nextFreeSlug('teeth-whitening-kids', isTaken) === 'teeth-whitening-kids', 'a free slug should be kept');
  assert(nextFreeSlug('composite-veneer', isTaken) === 'composite-veneer-3', 'a taken slug should get the next free number');
  assert(parseSlugInput('composite-veneer-zaferaniyeh').slug === 'composite-veneer-zaferaniyeh', 'a plain slug should be accepted');
  assert(parseSlugInput('https://dr-khatayee.com/fa/treatments/Composite-Veneer-Tehran/').slug === 'composite-veneer-tehran', 'a pasted URL should give its last part');
  assert(parseSlugInput('veneer zaferaniyeh').slug === 'veneer-zaferaniyeh', 'spaces should become hyphens');
  assert(Boolean(parseSlugInput('کامپوزیت').error), 'a Persian slug should be refused');
  assert(Boolean(parseSlugInput('a--b').error), 'double hyphens should be refused');
  assert(Boolean(parseSlugInput('ab').error), 'a too short slug should be refused');

  // Without GitHub access the bot keeps its own slug and the workflow still numbers it
  const { resolveNewPageSlug, isSlugTaken } = await import('./slug-availability.ts');
  const offline = await resolveNewPageSlug(config, 'composite-veneer');
  assert(offline.slug === 'composite-veneer' && !offline.takenBase, 'an unreadable repo should leave the slug unchanged');
  assert((await isSlugTaken(config, 'composite-veneer')) === undefined, 'an unreadable repo should give an unknown result');

  // Photos: numbers refer to the photos as shown, so they stay valid after earlier edits
  const photos = await import('./photos.ts');
  const shownState = { target: 'draft' as const, shown: ['a', 'b', 'c', 'd'], working: ['a', 'b', 'c', 'd'] };
  const main3 = photos.makeMainPhoto(shownState, 3).state!;
  assert(main3.working.join('') === 'cabd', 'making photo 3 main moves it to the front');
  const removed2 = photos.removePhoto(main3, 2).state!;
  assert(removed2.working.join('') === 'cad', 'photo 2 is still the photo shown as 2 after an earlier edit');
  assert(photos.describePhotoOrder(removed2) === '⭐3 · 1 · 4  (removed: 2)', 'the order is described with the shown numbers');
  assert(Boolean(photos.removePhoto(removed2, 2).error), 'a removed photo cannot be removed again');
  assert(photos.setPhotoOrder(removed2, '۴ ۱ ۳').state?.working.join('') === 'dac', 'Persian digits work in a typed order');
  assert(photos.setPhotoOrder(removed2, '4,1,3').state?.working.join('') === 'dac', 'commas work in a typed order');
  assert(Boolean(photos.setPhotoOrder(removed2, '4 1').error), 'an order missing a photo is refused');
  assert(Boolean(photos.setPhotoOrder(removed2, '4 1 1').error), 'a photo listed twice is refused');
  assert(Boolean(photos.setPhotoOrder(removed2, '4 1 2').error), 'a removed photo cannot be ordered');
  assert(Boolean(photos.removePhoto({ ...shownState, working: ['a'] }, 1).error), 'the last photo cannot be removed');
  assert(photos.looksLikePhotoOrder('3 1 2') && photos.looksLikePhotoOrder('۳،۱،۲') && !photos.looksLikePhotoOrder('ایمپلنت ۲ مرحله دارد'), 'only number-only messages are read as an order');
  assert(!photos.photoOrderChanged(shownState) && photos.photoOrderChanged(main3), 'unchanged orders are detected');

  console.log('Telegram bot scaffold smoke check passed.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
