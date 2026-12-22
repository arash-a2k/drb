import Anthropic from '@anthropic-ai/sdk';
import type { AiCompletionRequest, AiModelClient, AiTask } from './orchestrator.ts';

type Effort = 'low' | 'medium' | 'high';

type StepSettings = {
  /** Environment variable that overrides the model for this step (e.g. a GitHub Actions repo variable). */
  modelEnv: string;
  defaultModel: string;
  effort: Effort;
  maxTokens: number;
};

/**
 * Model per pipeline step. Writing, checking and translating Persian medical content need a strong model;
 * choosing a page layout does not. Override any step with its environment variable, no code change needed.
 */
export const stepSettings: Record<AiTask, StepSettings> = {
  'classify-page-type': { modelEnv: 'ANTHROPIC_MODEL_CLASSIFY', defaultModel: 'claude-haiku-5-5', effort: 'low', maxTokens: 8000 },
  'seo-page-optimizer': { modelEnv: 'ANTHROPIC_MODEL_WRITE', defaultModel: 'claude-sonnet-5-5', effort: 'high', maxTokens: 32000 },
  'seo-light-edit': { modelEnv: 'ANTHROPIC_MODEL_WRITE', defaultModel: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 32000 },
  'fidelity-check': { modelEnv: 'ANTHROPIC_MODEL_REVIEW', defaultModel: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 16000 },
  'translate-page': { modelEnv: 'ANTHROPIC_MODEL_TRANSLATE', defaultModel: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 32000 },
  'revise-page': { modelEnv: 'ANTHROPIC_MODEL_REVISE', defaultModel: 'claude-sonnet-5-5', effort: 'high', maxTokens: 32000 },
  // A yes/no comparison of short titles: Haiku is enough. Rewriting a title needs Sonnet's Persian.
  'seo-overlap-check': { modelEnv: 'ANTHROPIC_MODEL_CLASSIFY', defaultModel: 'claude-haiku-5-5', effort: 'low', maxTokens: 4000 },
  'seo-title-fix': { modelEnv: 'ANTHROPIC_MODEL_WRITE', defaultModel: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 4000 },
};

export function resolveModel(task: AiTask, env: NodeJS.ProcessEnv = process.env): string {
  const settings = stepSettings[task];
  return env[settings.modelEnv]?.trim() || settings.defaultModel;
}

export type AnthropicClientOptions = {
  apiKey?: string;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
};

function buildUserMessage(request: AiCompletionRequest): string {
  const parts = [
    'Task input (JSON):',
    '```json',
    JSON.stringify(request.input, null, 2),
    '```',
  ];
  if (request.feedback) {
    parts.push(
      '',
      'Your previous answer to this task was rejected by an automated check:',
      request.feedback,
      'Fix every problem listed above and return the complete answer again.',
    );
  }
  return parts.join('\n');
}

export class AnthropicModelClient implements AiModelClient {
  private readonly client: Anthropic;
  private readonly logger?: Pick<Console, 'info' | 'warn' | 'error'>;

  constructor(options: AnthropicClientOptions = {}) {
    const apiKey = options.apiKey || process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is required to initialize AnthropicModelClient');
    }
    this.client = new Anthropic({ apiKey });
    this.logger = options.logger;
  }

  async completeJson(request: AiCompletionRequest): Promise<string> {
    const settings = stepSettings[request.task];
    const model = resolveModel(request.task);

    const stream = this.client.beta.messages.stream({
      model,
      max_tokens: settings.maxTokens,
      // On a safety decline, the API re-runs the request on a fallback model it picks; models without
      // fallback support simply run alone.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: request.prompt,
      messages: [{ role: 'user', content: buildUserMessage(request) }],
      output_config: {
        effort: settings.effort,
        ...(request.schema ? { format: { type: 'json_schema' as const, schema: request.schema } } : {}),
      },
    });
    const message = await stream.finalMessage();

    this.logger?.info(
      `[ai] ${request.task} model=${message.model} input_tokens=${message.usage.input_tokens} output_tokens=${message.usage.output_tokens} stop=${message.stop_reason}`,
    );

    if (message.stop_reason === 'refusal') {
      const details = message.stop_details;
      throw new Error(`Model declined the ${request.task} request${details?.category ? ` (${details.category})` : ''}`);
    }
    if (message.stop_reason === 'max_tokens') {
      throw new Error(`Model output for ${request.task} hit the ${settings.maxTokens}-token limit and was cut off`);
    }

    const text = message.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    if (!text.trim()) {
      throw new Error(`Model returned no text for ${request.task}`);
    }
    return text;
  }
}
