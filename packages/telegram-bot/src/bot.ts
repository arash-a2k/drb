import { Bot, InlineKeyboard, type Context } from 'grammy';
import type { BotConfig } from './config.ts';
import {
  type ContentMode,
  type UserDraft,
  DEFAULT_CONTENT_MODE,
  getDraft,
  saveDraft,
  deleteDraft,
  getUserActiveDraftId,
  setUserActiveDraftId,
} from './draft-store.ts';
import { getGitHubDispatchToken } from './github-auth.ts';
import {
  findActiveBotPR,
  extractSlugFromPR,
  addPRComment,
  markPRReadyForReview,
  getLatestClinicalApproval,
  fetchPageDraft,
  previewUrlFor,
} from './github-pr.ts';
import {
  type PhotoEditState,
  describePhotoOrder,
  looksLikePhotoOrder,
  makeMainPhoto,
  photoOrderChanged,
  removePhoto,
  setPhotoOrder,
} from './photos.ts';
import { logger } from './logger.ts';
import { generateSeoSlug, parseSlugInput } from './slug.ts';
import { clearSlugCache, isSlugTaken, resolveNewPageSlug, type SlugCheck } from './slug-availability.ts';

const dentistCommands = [
  ['/start', 'Onboarding and authorization check'],
  ['/help', 'List available commands'],
  ['/newpage', 'Start a new page draft session'],
  ['/cancel', 'Clear current draft session'],
  ['/status', 'Show the active draft or job stage'],
  ['/revise', 'Request changes to the preview: /revise <notes>'],
  ['/photos', 'Reorder the photos or choose the main photo'],
  ['/approve', 'Approve the current preview'],
] as const;

export type UserSession = UserDraft;

/** GitHub caps workflow_dispatch inputs at 65,535 characters in total; stay well below it. */
export const MAX_SOURCE_TEXT_CHARS = 12000;

async function startNewDraft(config: BotConfig, userId: number, chatId?: string, contentMode?: ContentMode): Promise<UserDraft> {
  const newDraft: UserDraft = {
    draftId: `d-${Date.now().toString(36)}-${userId}`,
    userId,
    chatId,
    photoFileIds: [],
    contentMode,
    status: 'draft',
    updatedAt: new Date().toISOString(),
  };
  await saveDraft(config.storageBucket, newDraft);
  await setUserActiveDraftId(config.storageBucket, userId, newDraft.draftId);
  return newDraft;
}

async function getOrCreateDraft(config: BotConfig, userId: number, chatId?: string): Promise<UserDraft> {
  const activeId = await getUserActiveDraftId(config.storageBucket, userId);
  if (activeId) {
    const existing = await getDraft(config.storageBucket, activeId);
    if (existing) {
      if (chatId) existing.chatId = chatId;
      return existing;
    }
  }
  return startNewDraft(config, userId, chatId);
}

/**
 * Draft that new text and photos should go into. Once a draft has been sent for generation, new
 * content starts a fresh draft instead of silently changing the page that is being built.
 */
async function getDraftForNewContent(
  config: BotConfig,
  userId: number,
  chatId?: string,
): Promise<{ draft: UserDraft; startedNew: boolean }> {
  const draft = await getOrCreateDraft(config, userId, chatId);
  if (draft.status === 'draft' || draft.status === 'failed') {
    return { draft, startedNew: false };
  }
  return { draft: await startNewDraft(config, userId, chatId, draft.contentMode), startedNew: true };
}

/**
 * Adds a message to the draft's text. Dentists often send their notes in several messages,
 * so every message is kept, in order. Returns false if the text would become too long.
 */
export function appendDraftText(draft: UserDraft, message: string): boolean {
  const text = message.trim();
  if (!text) return true;
  const combined = draft.text ? `${draft.text}\n\n${text}` : text;
  if (combined.length > MAX_SOURCE_TEXT_CHARS) return false;
  draft.text = combined;
  if (!draft.title) {
    draft.title = text.split('\n').map((line) => line.trim()).find(Boolean);
  }
  return true;
}

const NEW_DRAFT_NOTICE = '🆕 Your previous page was already sent for generation, so this starts a new page draft.\nTo change the page you already generated, use /revise <notes>.';
const TEXT_TOO_LONG_NOTICE = `⚠️ That message would make the page text longer than ${MAX_SOURCE_TEXT_CHARS} characters, so it was not added. Send /newpage to start over, or generate the page with the text so far.`;

function getUserId(ctx: Context): number | undefined {
  return ctx.from?.id;
}

function getUserLabel(ctx: Context): string {
  const user = ctx.from;
  if (!user) return 'unknown';
  return [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || String(user.id);
}

function isAdmin(ctx: Context, config: BotConfig): boolean {
  const userId = getUserId(ctx);
  return Boolean(userId && config.adminTelegramIds.has(userId));
}

function buildHelpText(): string {
  const lines = [
    'Available commands:',
    ...dentistCommands.map(([command, description]) => `${command} - ${description}`),
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Photos: reorder, choose the main photo (the first one), remove
// ---------------------------------------------------------------------------

function photoControlText(state: PhotoEditState): string {
  return [
    '🖼️ *Photos*: the first photo is the main photo at the top of the page.',
    '',
    `Order now: ${describePhotoOrder(state)}`,
    '',
    'Tap ⭐ to make a photo the main one or 🗑 to remove it, or send the full order as numbers, e.g. `3 1 2`.',
    state.target === 'pr'
      ? 'Tap *Apply* when you are done; the preview is rebuilt in a few minutes.'
      : 'Changes are saved right away.',
  ].join('\n');
}

function photoKeyboard(draftId: string, state: PhotoEditState): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const numbers = state.shown.map((_, index) => index + 1);
  numbers.forEach((n) => {
    keyboard.text(`⭐ ${n}`, `ph:${draftId}:m:${n}`);
    if (n % 5 === 0 && n < numbers.length) keyboard.row();
  });
  keyboard.row();
  numbers.forEach((n) => {
    keyboard.text(`🗑 ${n}`, `ph:${draftId}:r:${n}`);
    if (n % 5 === 0 && n < numbers.length) keyboard.row();
  });
  keyboard.row();
  if (state.target === 'pr') {
    keyboard.text('✅ Apply to preview', `ph:${draftId}:a:0`).text('✖ Cancel', `ph:${draftId}:x:0`);
  } else {
    keyboard.text('✅ Done', `ph:${draftId}:x:0`);
  }
  return keyboard;
}

/** Sends the photos numbered 1..N: as an album when their Telegram ids are known, else as a list. */
async function sendNumberedPhotos(
  ctx: Context,
  photos: Array<{ fileId?: string; label: string }>,
  previewUrl?: string,
): Promise<void> {
  if (photos.length && photos.every((photo) => photo.fileId)) {
    await ctx.replyWithMediaGroup(photos.map((photo, index) => ({ type: 'photo' as const, media: photo.fileId as string, caption: String(index + 1) })));
    return;
  }
  const lines = photos.map((photo, index) => `${index + 1}. ${photo.label}`);
  await ctx.reply(
    ['This page was made before the bot kept the photos, so here they are by description:', '', ...lines, ...(previewUrl ? ['', `See them on the preview: ${previewUrl}`] : [])].join('\n'),
  );
}

/** Saves a draft-photo edit into the draft, keeping any photo sent while the list was open. */
function applyDraftPhotoEdit(draft: UserDraft, state: PhotoEditState): void {
  const addedMeanwhile = draft.photoFileIds.filter((id) => !state.shown.includes(id));
  draft.photoFileIds = [...state.working, ...addedMeanwhile];
}

/** Sets the URL ending the dentist typed after tapping Change URL. */
async function handleSlugReply(ctx: Context, config: BotConfig, draft: UserDraft, input: string): Promise<void> {
  const keepKeyboard = () => new InlineKeyboard().text('« Keep the suggested URL', `action:keep_slug:${draft.draftId}`);
  const parsed = parseSlugInput(input);
  if (!parsed.slug) {
    await ctx.reply(`⚠️ ${parsed.error}`, { reply_markup: keepKeyboard(), parse_mode: 'Markdown' });
    return;
  }
  if (await isSlugTaken(config, parsed.slug)) {
    await ctx.reply(`⚠️ \`/treatments/${parsed.slug}\` is already used. Send another URL ending, or keep the suggested one.`, {
      reply_markup: keepKeyboard(),
      parse_mode: 'Markdown',
    });
    return;
  }
  draft.customSlug = parsed.slug;
  draft.activeSlug = undefined;
  draft.awaitingSlug = false;
  await saveDraft(config.storageBucket, draft);
  const card = await intakeCard(config, draft);
  await ctx.reply(`✅ URL set to \`/treatments/${parsed.slug}\`.\n\n${card.text}`, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
}

const MAX_DISPATCHES_PER_DAY = 5;
const userDispatchTimestamps = new Map<number, number[]>();

export function checkAndRecordRateLimit(userId: number): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  const timestamps = (userDispatchTimestamps.get(userId) || []).filter((t) => t > oneDayAgo);

  if (timestamps.length >= MAX_DISPATCHES_PER_DAY) {
    userDispatchTimestamps.set(userId, timestamps);
    return { allowed: false, remaining: 0 };
  }

  timestamps.push(now);
  userDispatchTimestamps.set(userId, timestamps);
  return { allowed: true, remaining: MAX_DISPATCHES_PER_DAY - timestamps.length };
}

export async function dispatchWorkflow(
  config: BotConfig,
  workflowFile: string,
  inputs: Record<string, string>,
): Promise<void> {
  const token = await getGitHubDispatchToken(config);
  const repo = config.githubRepo || 'arash-a2k/drb';
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/dispatches`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: 'master',
      inputs,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GitHub workflow dispatch failed (${response.status}): ${errorText}`);
  }
}

const contentModeLabels: Record<ContentMode, string> = {
  preserve: '🪶 Light Touch',
  rewrite: '✍️ SEO Rewrite',
};

const contentModeDescriptions: Record<ContentMode, string> = {
  preserve: 'keeps your text, adds headings and light SEO edits',
  rewrite: 'restructures your text into a full SEO page, using only your facts',
};

function draftContentMode(draft: UserDraft): ContentMode {
  return draft.contentMode || DEFAULT_CONTENT_MODE;
}

const formatLabels: Record<string, string> = {
  'content-with-image-grid': '🖼️ Treatment (Grid)',
  'solo-image-content-lines': '🌟 Hero with Sections',
  'single-column': '📝 Single Column',
  'two-column': '👥 Two Column',
  'gallery-only': '📸 Gallery Only',
};

/**
 * URL ending a draft will be created with. A slug the bot picks from the text gets -2, -3, ...
 * when a page or open PR already uses it; the dentist can choose another with Change URL.
 */
async function draftSlugCheck(config: BotConfig, draft: UserDraft): Promise<SlugCheck> {
  if (draft.activeSlug && !/^page-\d+$/.test(draft.activeSlug)) return { slug: draft.activeSlug };
  if (draft.customSlug) return { slug: draft.customSlug };
  return resolveNewPageSlug(config, generateSeoSlug(draft.title || '', draft.text || ''));
}

async function intakeCard(config: BotConfig, draft: UserDraft): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const slugCheck = draft.title || draft.text ? await draftSlugCheck(config, draft) : undefined;
  return buildIntakeCard(draft, slugCheck);
}

function buildIntakeCard(session: UserSession, slugCheck?: SlugCheck): { text: string; keyboard: InlineKeyboard } {
  const titleText = session.title ? `📝 *Title:* ${session.title}` : '📝 *Title:* _(Send text to set)_';
  const photoText = `📸 *Photos:* ${session.photoFileIds.length} uploaded`;
  const formatText = `🎨 *Layout:* ${session.pageType ? (formatLabels[session.pageType] || session.pageType) : '⚡ Auto (AI Recommended)'}`;
  const mode = draftContentMode(session);
  const modeText = `🧭 *Mode:* ${contentModeLabels[mode]} (${contentModeDescriptions[mode]})`;
  const charsText = session.text ? `🧾 *Text:* ${session.text.length} characters` : '';
  const slugText = slugCheck ? `🔗 *SEO URL:* \`/treatments/${slugCheck.slug}\`` : '';
  const slugTakenText = slugCheck?.takenBase
    ? `ℹ️ A page at \`/treatments/${slugCheck.takenBase}\` already exists, so a number was added. Tap *Change URL* to choose a different one.`
    : '';

  const textLines = [
    '📄 *Page Draft Session*',
    '',
    titleText,
    photoText,
    formatText,
    modeText,
  ];
  if (charsText) textLines.push(charsText);
  if (slugText) textLines.push(slugText);
  if (slugTakenText) textLines.push(slugTakenText);
  textLines.push(
    '',
    session.title
      ? 'Send more messages to add to the text. Tap *Generate Preview* when ready, or change mode and layout below.'
      : 'Send your page description or treatment details to begin.'
  );
  const text = textLines.join('\n');

  const keyboard = new InlineKeyboard();
  if (session.title || session.text) {
    keyboard.text('🚀 Generate Preview', `action:generate:${session.draftId}`).row();
  }
  if (slugCheck?.takenBase || session.customSlug) {
    keyboard.text('🔗 Change URL', `action:change_slug:${session.draftId}`).row();
  }
  if (session.photoFileIds.length >= 2) {
    keyboard.text(`🖼️ Photos (${session.photoFileIds.length}): order & main photo`, `ph:${session.draftId}:show:0`).row();
  }
  const otherMode: ContentMode = mode === 'preserve' ? 'rewrite' : 'preserve';
  keyboard
    .text(`🧭 Switch to ${contentModeLabels[otherMode]}`, `action:set_mode:${session.draftId}:${otherMode}`)
    .row()
    .text(`🎨 Layout: ${session.pageType ? (formatLabels[session.pageType] || session.pageType) : 'Auto ▾'}`, `action:choose_format:${session.draftId}`)
    .row()
    .text('❌ Clear Draft', `action:cancel:${session.draftId}`);

  return { text, keyboard };
}

export function createTelegramBot(config: BotConfig): Bot {
  const bot = new Bot(config.telegramBotToken);

  bot.use(async (ctx, next) => {
    const userId = getUserId(ctx);
    const chatId = ctx.chat?.id;

    // Check user allowlist
    if (!userId || !config.allowedTelegramIds.has(userId)) {
      logger.warn('Blocked unauthorized Telegram user (silent drop)', {
        telegramUserId: userId,
        chatId,
        username: ctx.from?.username,
      });
      // SILENT DROP: Do NOT reply. Replying consumes compute, leaks bot presence, and allows spam enumeration.
      return;
    }

    // Check chat allowlist if configured
    if (config.allowedChatIds && config.allowedChatIds.size > 0) {
      if (!chatId || !config.allowedChatIds.has(chatId)) {
        logger.warn('Blocked message from unauthorized chat (silent drop)', {
          chatId,
          telegramUserId: userId,
        });
        return;
      }
    }

    logger.info('Accepted Telegram update', {
      telegramUserId: userId,
      chatId,
      username: ctx.from?.username,
      updateId: ctx.update.update_id,
    });
    await next();
  });

  bot.command('start', async (ctx) => {
    await ctx.reply(
      `Welcome ${getUserLabel(ctx)}. Authorization confirmed.\nSend text and photos to start creating a new website page, or use /help to see commands.`
    );
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(buildHelpText());
  });

  bot.command('newpage', async (ctx) => {
    const userId = getUserId(ctx);
    if (userId) {
      await startNewDraft(config, userId, ctx.chat ? String(ctx.chat.id) : undefined);
    }
    await ctx.reply('New page draft started. Send your treatment notes (in one or more messages), title, and photos.');
  });

  bot.command('cancel', async (ctx) => {
    const userId = getUserId(ctx);
    if (userId) {
      const activeId = await getUserActiveDraftId(config.storageBucket, userId);
      if (activeId) {
        await deleteDraft(config.storageBucket, activeId);
      }
      await setUserActiveDraftId(config.storageBucket, userId, undefined);
    }
    await ctx.reply('Current draft session cleared. Send text or photos anytime to start anew.');
  });

  bot.command('status', async (ctx) => {
    const userId = getUserId(ctx);
    const chatId = ctx.chat ? String(ctx.chat.id) : undefined;
    const activeId = userId ? await getUserActiveDraftId(config.storageBucket, userId) : undefined;
    const draft = activeId ? await getDraft(config.storageBucket, activeId) : undefined;

    // 1. If persistent draft has content being actively composed, show draft card
    if (draft && (draft.title || draft.photoFileIds.length)) {
      const card = await intakeCard(config, draft);
      await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
      return;
    }

    // 2. Otherwise query GitHub API for active PR (survives Cloud Run restarts)
    const activePr = await findActiveBotPR(config, {
      slug: draft?.activeSlug,
      chatId,
    });

    if (activePr) {
      const slug = extractSlugFromPR(activePr);
      if (draft) {
        draft.activeSlug = slug;
        draft.activeBranch = activePr.head?.ref;
        await saveDraft(config.storageBucket, draft);
      }
      const draftStatus = activePr.draft ? '🩺 Clinical Draft (Pending Approval)' : '✅ Ready for Merge';
      const statusText = [
        `📄 *Active Page PR:* #${activePr.number}`,
        `📝 *Slug:* \`${slug}\``,
        `🌿 *Branch:* \`${activePr.head?.ref}\``,
        `📊 *Status:* ${draftStatus}`,
        `🔗 *PR Link:* ${activePr.html_url}`,
        '',
        '_To request changes:_ `/revise <notes>`',
        '_To approve preview:_ `/approve`',
      ].join('\n');
      await ctx.reply(statusText, { parse_mode: 'Markdown' });
      return;
    }

    await ctx.reply('No active draft session or open PR found. Send text or photos to start creating a page.');
  });

  bot.command('revise', async (ctx) => {
    const userId = getUserId(ctx);
    const draft = userId ? await getOrCreateDraft(config, userId, ctx.chat ? String(ctx.chat.id) : undefined) : undefined;
    const feedback = ctx.match?.trim();

    if (!feedback) {
      await ctx.reply('Usage: `/revise <your revision notes>`\nExample: `/revise make the introduction shorter and emphasize ceramic quality`', {
        parse_mode: 'Markdown',
      });
      return;
    }

    const chatId = String(ctx.chat?.id);

    // If activeSlug or activeBranch missing (e.g. Cloud Run cold start), rehydrate from GitHub PRs
    if (!draft?.activeSlug || !draft?.activeBranch) {
      const activePr = await findActiveBotPR(config, {
        slug: draft?.activeSlug,
        chatId,
      });

      if (activePr) {
        const slug = extractSlugFromPR(activePr);
        if (draft) {
          draft.activeSlug = slug;
          draft.activeBranch = activePr.head?.ref;
          await saveDraft(config.storageBucket, draft);
        }
      }
    }

    if (!draft?.activeSlug || !draft?.activeBranch) {
      await ctx.reply('No active preview found to revise. Generate a page first or check /status.');
      return;
    }

    const slug = draft.activeSlug;
    const branch = draft.activeBranch;

    // Finding 1 safeguard: Never allow revision to target master or main
    if (branch === 'master' || branch === 'main') {
      await ctx.reply('⚠️ Cannot revise master/main directly. Revisions must target a bot feature branch.');
      return;
    }

    if (userId) {
      const rateCheck = checkAndRecordRateLimit(userId);
      if (!rateCheck.allowed) {
        await ctx.reply(
          '⚠️ *Daily limit reached:* You have reached the maximum limit of 5 page generations/revisions per 24 hours. Please wait before submitting more requests.',
          { parse_mode: 'Markdown' }
        );
        return;
      }
    }

    try {
      await dispatchWorkflow(
        config,
        'bot-revise-page.yml',
        {
          chat_id: chatId,
          slug,
          branch,
          revision_text: feedback,
        },
      );

      await ctx.reply(`⏳ *Revision submitted!* GitHub Actions is updating preview for \`${slug}\`...`, {
        parse_mode: 'Markdown',
      });
    } catch (err) {
      logger.error('Failed to dispatch revision workflow', { error: err });
      await ctx.reply('❌ Failed to submit revision. Please try again later or contact an administrator.');
    }
  });

  /** Shows the draft's own photos for reordering (before the page is generated). */
  async function startDraftPhotoEdit(ctx: Context, draft: UserDraft): Promise<void> {
    if (draft.status !== 'draft' && draft.status !== 'failed') {
      await ctx.reply('This page was already sent for generation. Send /photos to change the photos on its preview.');
      return;
    }
    if (draft.photoFileIds.length < 2) {
      await ctx.reply('Send at least two photos to choose their order.');
      return;
    }
    const state: PhotoEditState = { target: 'draft', shown: [...draft.photoFileIds], working: [...draft.photoFileIds] };
    draft.photoEdit = state;
    await saveDraft(config.storageBucket, draft);
    await sendNumberedPhotos(ctx, state.shown.map((fileId, index) => ({ fileId, label: `Photo ${index + 1}` })));
    await ctx.reply(photoControlText(state), { reply_markup: photoKeyboard(draft.draftId, state), parse_mode: 'Markdown' });
  }

  bot.command('photos', async (ctx) => {
    const userId = getUserId(ctx);
    if (!userId) return;
    const chatId = ctx.chat ? String(ctx.chat.id) : undefined;
    const draft = await getOrCreateDraft(config, userId, chatId);

    // A page still being prepared: its own photos.
    if ((draft.status === 'draft' || draft.status === 'failed') && draft.photoFileIds.length) {
      await startDraftPhotoEdit(ctx, draft);
      return;
    }

    // Otherwise the open page PR: read its photos from GitHub.
    const activePr = await findActiveBotPR(config, { slug: draft.activeSlug, chatId });
    if (!activePr) {
      await ctx.reply('No page with photos found. Send photos to start a page, or check /status.');
      return;
    }
    const slug = extractSlugFromPR(activePr);
    const branch = activePr.head?.ref;
    if (!slug || !branch || branch === 'master' || branch === 'main') {
      await ctx.reply('Could not find the page of the open PR. Check /status.');
      return;
    }
    const pageDraft = await fetchPageDraft(config, slug, branch);
    if (!pageDraft) {
      await ctx.reply('Could not read the page\'s photos from GitHub. Please try again in a minute.');
      return;
    }
    if (pageDraft.images.length < 2) {
      await ctx.reply(`The page \`${slug}\` has ${pageDraft.images.length} photo(s), so there is no order to choose.`, { parse_mode: 'Markdown' });
      return;
    }
    const fileName = (src: string) => src.split('/').pop() || src;
    const shown = pageDraft.images.map((image) => fileName(image.src));
    const state: PhotoEditState = { target: 'pr', shown, working: [...shown], slug, branch };
    draft.photoEdit = state;
    await saveDraft(config.storageBucket, draft);
    await sendNumberedPhotos(
      ctx,
      pageDraft.images.map((image, index) => ({ fileId: image.telegramFileId, label: image.alt?.fa || `Photo ${index + 1}` })),
      previewUrlFor(pageDraft),
    );
    await ctx.reply(`📄 Page \`${slug}\` (PR #${activePr.number})\n\n${photoControlText(state)}`, {
      reply_markup: photoKeyboard(draft.draftId, state),
      parse_mode: 'Markdown',
    });
  });

  bot.callbackQuery(/^ph:(.+):(show|m|r|a|x):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const [, draftId, op, numberText] = ctx.match;
    const draft = await getDraft(config.storageBucket, draftId);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }
    if (op === 'show') {
      await startDraftPhotoEdit(ctx, draft);
      return;
    }
    const state = draft.photoEdit;
    if (!state) {
      await ctx.reply('This photo list is no longer open. Send /photos to open it again.');
      return;
    }

    if (op === 'x') {
      draft.photoEdit = undefined;
      await saveDraft(config.storageBucket, draft);
      await ctx.editMessageText(state.target === 'pr' ? '🖼️ Photo changes cancelled.' : `🖼️ Photos saved: ${describePhotoOrder(state)}`).catch(() => undefined);
      if (state.target === 'draft') {
        const card = await intakeCard(config, draft);
        await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
      }
      return;
    }

    if (op === 'a') {
      if (state.target !== 'pr' || !state.slug || !state.branch) return;
      if (!photoOrderChanged(state)) {
        await ctx.reply('Nothing has changed yet. Tap ⭐ or 🗑, or send the order as numbers.');
        return;
      }
      const userId = getUserId(ctx);
      if (userId && !checkAndRecordRateLimit(userId).allowed) {
        await ctx.reply('⚠️ *Daily limit reached:* please wait before submitting more changes.', { parse_mode: 'Markdown' });
        return;
      }
      try {
        await dispatchWorkflow(config, 'bot-revise-page.yml', {
          chat_id: draft.chatId || String(ctx.chat?.id),
          slug: state.slug,
          branch: state.branch,
          photo_order: state.working.join(','),
        });
        draft.photoEdit = undefined;
        await saveDraft(config.storageBucket, draft);
        await ctx.editMessageText(`⏳ Updating the photos of \`${state.slug}\`: ${describePhotoOrder(state)}\nYou will get the new preview link here in a few minutes.`, { parse_mode: 'Markdown' }).catch(() => undefined);
      } catch (err) {
        logger.error('Failed to dispatch photo edit', { error: err });
        await ctx.reply('❌ Could not start the photo update. Please try again later.');
      }
      return;
    }

    const number = Number(numberText);
    const result = op === 'm' ? makeMainPhoto(state, number) : removePhoto(state, number);
    if (!result.state) {
      await ctx.reply(`⚠️ ${result.error}`);
      return;
    }
    if (state.target === 'draft') {
      if (draft.status !== 'draft' && draft.status !== 'failed') {
        draft.photoEdit = undefined;
        await saveDraft(config.storageBucket, draft);
        await ctx.reply('This page was already sent for generation. Send /photos to change the photos on its preview.');
        return;
      }
      applyDraftPhotoEdit(draft, result.state);
    }
    draft.photoEdit = result.state;
    await saveDraft(config.storageBucket, draft);
    await ctx.editMessageText(photoControlText(result.state), {
      reply_markup: photoKeyboard(draftId, result.state),
      parse_mode: 'Markdown',
    }).catch(() => undefined); // "message is not modified" when the photo already was the main one
  });

  bot.command('approve', async (ctx) => {
    const userId = getUserId(ctx);
    const chatId = ctx.chat ? String(ctx.chat.id) : undefined;
    const activeId = userId ? await getUserActiveDraftId(config.storageBucket, userId) : undefined;
    const draft = activeId ? await getDraft(config.storageBucket, activeId) : undefined;

    // Rehydrate PR from GitHub if needed
    const activePr = await findActiveBotPR(config, {
      slug: draft?.activeSlug,
      chatId,
    });

    if (!activePr) {
      await ctx.reply('No active page PR found to approve. Generate a page first or check /status.');
      return;
    }

    const slug = extractSlugFromPR(activePr);
    const userLabel = getUserLabel(ctx);
    const currentSha = activePr.head?.sha;

    if (!currentSha) {
      await ctx.reply('❌ Unable to determine PR commit SHA. Please try again or approve directly on GitHub.');
      return;
    }

    try {
      // 1. Post clinical approval comment to GitHub PR including the commit SHA
      const comment = [
        `### 🩺 Clinical Approval via Telegram`,
        ``,
        `- **Supervising Clinician:** ${userLabel} (Telegram ID: \`${userId}\`)`,
        `- **Approved Commit SHA:** \`${currentSha}\``,
        `- **Timestamp:** \`${new Date().toISOString()}\``,
        `- **Verification:** Clinical content accuracy and patient privacy requirements confirmed. Ready for merge to production.`,
      ].join('\n');

      await addPRComment(config, activePr.number, comment);

      // 2. Mark PR ready for review if in draft mode
      let markReadySuccess = true;
      if (activePr.draft && activePr.node_id) {
        markReadySuccess = await markPRReadyForReview(config, activePr.node_id);
      }

      logger.info('Clinical approval recorded on GitHub PR', {
        prNumber: activePr.number,
        slug,
        sha: currentSha,
        telegramUserId: userId,
        markReadySuccess,
      });

      if (!markReadySuccess) {
        await ctx.reply(
          `⚠️ *Clinical Approval Recorded on PR #${activePr.number}*, but converting the PR from Draft mode failed on GitHub.\n\nApproved Commit: \`${currentSha.slice(0, 7)}\`\nClinician: ${userLabel}\n\nPlease mark the PR ready for review directly on GitHub: ${activePr.html_url}`,
          { parse_mode: 'Markdown' }
        );
        return;
      }

      await ctx.reply(
        `✅ *Clinical Approval Recorded!*\n\nPR #${activePr.number} for \`${slug}\` (commit \`${currentSha.slice(0, 7)}\`) has been marked ready for review and approved by ${userLabel}.\n\nA maintainer can now review and merge the PR directly on GitHub: ${activePr.html_url}`,
        { parse_mode: 'Markdown' }
      );
    } catch (err) {
      logger.error('Failed to record approval on GitHub PR', { error: err });
      await ctx.reply('❌ Failed to record approval on GitHub PR. Please try again later or approve directly on GitHub.');
    }
  });

  bot.command('merge', async (ctx) => {
    const userId = getUserId(ctx);
    const chatId = ctx.chat ? String(ctx.chat.id) : undefined;
    const activeId = userId ? await getUserActiveDraftId(config.storageBucket, userId) : undefined;
    const draft = activeId ? await getDraft(config.storageBucket, activeId) : undefined;

    const activePr = await findActiveBotPR(config, {
      slug: draft?.activeSlug,
      chatId,
    });

    if (activePr) {
      await ctx.reply(
        `ℹ️ *Bot Merge Disabled:* For security, this bot cannot merge pull requests.\n\nA repository maintainer must review and merge PR #${activePr.number} directly on GitHub:\n${activePr.html_url}`,
        { parse_mode: 'Markdown' }
      );
    } else {
      await ctx.reply(
        'ℹ️ *Bot Merge Disabled:* The bot is restricted to creating draft pages, pushing revisions, and deploying previews. Production merges must be reviewed and performed directly on GitHub by a maintainer.',
        { parse_mode: 'Markdown' }
      );
    }
  });

  bot.callbackQuery(/^action:generate(?::(.+))?$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = getUserId(ctx);
    const callbackDraftId = ctx.match?.[1];

    let draft: UserDraft | undefined;
    if (callbackDraftId) {
      draft = await getDraft(config.storageBucket, callbackDraftId);
    }
    if (!draft && userId) {
      const activeId = await getUserActiveDraftId(config.storageBucket, userId);
      if (activeId) {
        draft = await getDraft(config.storageBucket, activeId);
      }
    }

    if (!draft || (!draft.title && !draft.text)) {
      await ctx.reply('No active draft found to generate. Send /newpage to start a new draft.');
      return;
    }

    if (userId) {
      const rateCheck = checkAndRecordRateLimit(userId);
      if (!rateCheck.allowed) {
        await ctx.reply(
          '⚠️ *Daily limit reached:* You have reached the maximum limit of 5 page generations/revisions per 24 hours. Please wait before submitting more requests.',
          { parse_mode: 'Markdown' }
        );
        return;
      }
    }

    const chatId = draft.chatId || String(ctx.chat?.id);
    const title = draft.title || 'Dental Service';
    const text = draft.text || draft.title || '';
    const photoFileIds = draft.photoFileIds.join(',');

    const { slug: computedSlug } = await draftSlugCheck(config, draft);
    draft.activeSlug = computedSlug;
    draft.awaitingSlug = false;
    draft.photoEdit = undefined;
    draft.status = 'dispatching';
    await saveDraft(config.storageBucket, draft);

    try {
      await dispatchWorkflow(config, 'bot-create-page.yml', {
        chat_id: chatId,
        title,
        text,
        photo_file_ids: photoFileIds,
        slug: computedSlug,
        page_type: draft.pageType || '',
        content_mode: draftContentMode(draft),
      });

      draft.status = 'dispatched';
      draft.lastDispatchedAt = new Date().toISOString();
      await saveDraft(config.storageBucket, draft);
      clearSlugCache();

      const rerunKeyboard = new InlineKeyboard()
        .text('🔄 Re-run Preview', `action:generate:${draft.draftId}`);

      await ctx.reply(
        `⏳ *Job started!* Building your page for *${title}* in ${contentModeLabels[draftContentMode(draft)]} mode and deploying the preview...\nTakes a few minutes. You will receive the preview link here once ready.`,
        { reply_markup: rerunKeyboard, parse_mode: 'Markdown' }
      );
    } catch (err) {
      draft.status = 'failed';
      await saveDraft(config.storageBucket, draft);
      logger.error('Failed to dispatch create-page workflow', { error: err });
      const retryKeyboard = new InlineKeyboard()
        .text('🔄 Retry Generate Preview', `action:generate:${draft.draftId}`);
      await ctx.reply('❌ Failed to start page generation. You can tap Retry below or try again later.', {
        reply_markup: retryKeyboard,
      });
    }
  });

  bot.callbackQuery(/^action:change_slug:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draft = await getDraft(config.storageBucket, ctx.match[1]);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }
    if (draft.status !== 'draft' && draft.status !== 'failed') {
      await ctx.reply('This page was already sent for generation, so its URL can no longer be changed here.');
      return;
    }
    draft.awaitingSlug = true;
    await saveDraft(config.storageBucket, draft);
    const { slug } = await draftSlugCheck(config, draft);
    const keyboard = new InlineKeyboard().text(`« Keep /treatments/${slug}`, `action:keep_slug:${draft.draftId}`);
    await ctx.reply(
      '🔗 Send the new URL ending in English, for example `composite-veneer-zaferaniyeh`.\nUse only lowercase letters, numbers and hyphens.',
      { reply_markup: keyboard, parse_mode: 'Markdown' }
    );
  });

  bot.callbackQuery(/^action:keep_slug:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draft = await getDraft(config.storageBucket, ctx.match[1]);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }
    draft.awaitingSlug = false;
    await saveDraft(config.storageBucket, draft);
    const card = await intakeCard(config, draft);
    await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  bot.callbackQuery(/^action:set_mode:(.+):(preserve|rewrite)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draftId = ctx.match[1];
    const mode = ctx.match[2] as ContentMode;
    const draft = await getDraft(config.storageBucket, draftId);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }

    draft.contentMode = mode;
    await saveDraft(config.storageBucket, draft);

    const card = await intakeCard(config, draft);
    await ctx.editMessageText(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  bot.callbackQuery(/^action:choose_format:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draftId = ctx.match[1];
    const draft = await getDraft(config.storageBucket, draftId);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }

    const keyboard = new InlineKeyboard()
      .text('⚡ Auto (AI Chooses)', `action:set_format:${draftId}:auto`).row()
      .text('🖼️ Treatment with Gallery', `action:set_format:${draftId}:content-with-image-grid`).row()
      .text('🌟 Hero with Sections', `action:set_format:${draftId}:solo-image-content-lines`).row()
      .text('📝 Single Column Article', `action:set_format:${draftId}:single-column`).row()
      .text('👥 Two Column Spotlight', `action:set_format:${draftId}:two-column`).row()
      .text('📸 Gallery Only', `action:set_format:${draftId}:gallery-only`).row()
      .text('« Back to Summary', `action:back_to_card:${draftId}`);

    await ctx.editMessageText(
      '🎨 *Select Page Layout Format*\n\n' +
      '• *Auto*: AI selects layout automatically based on content\n' +
      '• *Treatment with Gallery*: Full clinical treatment + image grid\n' +
      '• *Hero with Sections*: Top hero banner + sections\n' +
      '• *Single Column*: Clean text & FAQ article\n' +
      '• *Two Column*: Doctor / clinic intro spotlight\n' +
      '• *Gallery Only*: Before/after portfolio showcase',
      { reply_markup: keyboard, parse_mode: 'Markdown' }
    );
  });

  bot.callbackQuery(/^action:set_format:(.+?):(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draftId = ctx.match[1];
    const format = ctx.match[2];
    const draft = await getDraft(config.storageBucket, draftId);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }

    draft.pageType = format === 'auto' ? undefined : format;
    await saveDraft(config.storageBucket, draft);

    const card = await intakeCard(config, draft);
    await ctx.editMessageText(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  bot.callbackQuery(/^action:back_to_card:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const draftId = ctx.match[1];
    const draft = await getDraft(config.storageBucket, draftId);
    if (!draft) {
      await ctx.reply('Draft not found. Send /newpage to start.');
      return;
    }
    const card = await intakeCard(config, draft);
    await ctx.editMessageText(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  bot.callbackQuery(/^action:cancel(?::(.+))?$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = getUserId(ctx);
    const callbackDraftId = ctx.match?.[1];
    if (callbackDraftId) {
      await deleteDraft(config.storageBucket, callbackDraftId);
    }
    if (userId) {
      const activeId = await getUserActiveDraftId(config.storageBucket, userId);
      if (activeId) {
        await deleteDraft(config.storageBucket, activeId);
      }
      await setUserActiveDraftId(config.storageBucket, userId, undefined);
    }
    await ctx.reply('Draft session cleared.');
  });

  // Handle photos
  bot.on('message:photo', async (ctx) => {
    const userId = getUserId(ctx);
    if (!userId) return;

    const { draft, startedNew } = await getDraftForNewContent(config, userId, ctx.chat ? String(ctx.chat.id) : undefined);
    if (startedNew) await ctx.reply(NEW_DRAFT_NOTICE);
    const photos = ctx.message.photo;
    const highestResPhoto = photos[photos.length - 1];

    if (highestResPhoto) {
      if (draft.photoFileIds.length >= 10) {
        await ctx.reply('Maximum 10 photos per page reached.');
        return;
      }
      draft.photoFileIds.push(highestResPhoto.file_id);
    }

    if (ctx.message.caption && !appendDraftText(draft, ctx.message.caption)) {
      await ctx.reply(TEXT_TOO_LONG_NOTICE);
    }

    await saveDraft(config.storageBucket, draft);
    const card = await intakeCard(config, draft);
    await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  // Handle plain text
  bot.on('message:text', async (ctx) => {
    const userId = getUserId(ctx);
    if (!userId) return;

    const text = ctx.message.text.trim();
    if (text.startsWith('/')) {
      // Unrecognized command
      await ctx.reply('Unrecognized command. Use /help to see available commands.');
      return;
    }

    const activeDraftId = await getUserActiveDraftId(config.storageBucket, userId);
    const activeDraft = activeDraftId ? await getDraft(config.storageBucket, activeDraftId) : undefined;
    if (activeDraft?.awaitingSlug && (activeDraft.status === 'draft' || activeDraft.status === 'failed')) {
      await handleSlugReply(ctx, config, activeDraft, text);
      return;
    }
    if (activeDraft?.photoEdit && looksLikePhotoOrder(text)) {
      const state = activeDraft.photoEdit;
      const result = setPhotoOrder(state, text);
      if (!result.state) {
        await ctx.reply(`⚠️ ${result.error}`);
        return;
      }
      if (state.target === 'draft') {
        if (activeDraft.status !== 'draft' && activeDraft.status !== 'failed') {
          activeDraft.photoEdit = undefined;
          await saveDraft(config.storageBucket, activeDraft);
          await ctx.reply('This page was already sent for generation. Send /photos to change the photos on its preview.');
          return;
        }
        applyDraftPhotoEdit(activeDraft, result.state);
      }
      activeDraft.photoEdit = result.state;
      await saveDraft(config.storageBucket, activeDraft);
      await ctx.reply(photoControlText(result.state), { reply_markup: photoKeyboard(activeDraft.draftId, result.state), parse_mode: 'Markdown' });
      return;
    }

    const { draft, startedNew } = await getDraftForNewContent(config, userId, ctx.chat ? String(ctx.chat.id) : undefined);
    if (startedNew) await ctx.reply(NEW_DRAFT_NOTICE);
    if (!appendDraftText(draft, text)) {
      await ctx.reply(TEXT_TOO_LONG_NOTICE);
      return;
    }

    await saveDraft(config.storageBucket, draft);
    const card = await intakeCard(config, draft);
    await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'Markdown' });
  });

  bot.catch((error) => {
    logger.error('Telegram bot error', {
      error: error.error instanceof Error ? error.error.message : String(error.error),
    });
  });

  return bot;
}
