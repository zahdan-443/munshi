import type { Language, Message } from '../../shared/types';
import { searchKnowledge } from '../db';
import type { Env } from '../env';
import { decodeFirebaseToken, isDriverDostOwner } from '../driverDost';
import { buildSystemPrompt, RATE_SAFETY_RULE } from './prompt';
import { executeTool, TOOL_DECLARATIONS, type ToolContext } from './tools';

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiResponse {
  candidates?: Array<{
    content?: GeminiContent;
    finishReason?: string;
  }>;
  error?: { code?: number; message?: string; status?: string };
  promptFeedback?: { blockReason?: string };
}

export interface AssistantResult {
  text: string;
  toolCalls: string[];
}

export class AiNotConfiguredError extends Error {
  constructor() {
    super('Munshi AI is not configured. Add GEMINI_API_KEY in Cloudflare secrets.');
    this.name = 'AiNotConfiguredError';
  }
}

export class AiRequestError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
  }
}

function mergeHistory(messages: Message[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const message of messages) {
    if (message.role === 'system' || !message.content.trim()) continue;
    const role: GeminiContent['role'] = message.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts.push({ text: message.content });
    } else {
      contents.push({ role, parts: [{ text: message.content }] });
    }
  }
  return contents;
}

async function geminiGenerate(
  env: Env,
  systemPrompt: string,
  contents: GeminiContent[],
): Promise<GeminiContent> {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) throw new AiNotConfiguredError();
  const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        generationConfig: {
          temperature: 0.4,
          topP: 0.95,
          maxOutputTokens: 2048,
        },
      }),
    });
  } catch {
    throw new AiRequestError('Could not reach Gemini. Check the connection and try again.', 502);
  }

  let data: GeminiResponse;
  try {
    data = (await response.json()) as GeminiResponse;
  } catch {
    throw new AiRequestError('Gemini returned an unreadable response.', 502);
  }

  if (!response.ok) {
    const apiMessage = data.error?.message || '';
    if (response.status === 429) {
      throw new AiRequestError(
        'Gemini free limit reached for now. Please wait a minute and try again.',
        429,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new AiRequestError(
        'Gemini rejected the API key. Check GEMINI_API_KEY in Cloudflare secrets.',
        502,
      );
    }
    throw new AiRequestError(
      apiMessage ? `Gemini error: ${apiMessage.slice(0, 240)}` : 'Gemini request failed.',
      502,
    );
  }

  const content = data.candidates?.[0]?.content;
  if (!content || !Array.isArray(content.parts)) {
    const blocked = data.promptFeedback?.blockReason;
    throw new AiRequestError(
      blocked ? `Gemini blocked the request (${blocked}).` : 'Gemini returned an empty reply.',
      502,
    );
  }
  return { role: 'model', parts: content.parts };
}

function fakeReply(language: Language, userText: string): string {
  const intro: Record<Language, string> = {
    en: 'Munshi is in local preview mode (no Gemini key yet).',
    ur: 'منشی ابھی لوکل پری ویو موڈ میں ہے (Gemini key ابھی شامل نہیں)۔',
    roman: 'Munshi abhi local preview mode mein hai (Gemini key abhi add nahi hui).',
  };
  const rest: Record<Language, string> = {
    en: 'Once the Gemini key is added, I will answer this properly. Reminder: only you decide freight rates.',
    ur: 'Gemini key شامل ہونے کے بعد میں اس کا مکمل جواب دوں گا۔ یاد رہے: کرایہ صرف آپ طے کرتے ہیں۔',
    roman: 'Gemini key add hone ke baad main is ka proper jawab dunga. Yaad rahe: rate sirf aap decide karte hain.',
  };
  return `${intro[language]} ${rest[language]}\n\n> ${userText.slice(0, 160)}`;
}

export interface AssistantOptions {
  driverDostToken?: string;
}

export async function runAssistant(
  env: Env,
  messages: Message[],
  language: Language,
  options: AssistantOptions = {},
): Promise<AssistantResult> {
  const lastUser = [...messages].reverse().find((message) => message.role === 'user');
  if (!lastUser) throw new AiRequestError('No user message found.', 400);

  if (env.DEV_FAKE_AI === 'true' || env.DEV_FAKE_AI === '1') {
    return { text: fakeReply(language, lastUser.content), toolCalls: [] };
  }

  const knowledge = await searchKnowledge(env.DB, lastUser.content, 5);
  const ddIdentity = options.driverDostToken ? decodeFirebaseToken(options.driverDostToken) : null;
  const ddConnected = Boolean(ddIdentity && isDriverDostOwner(ddIdentity));
  const toolContext: ToolContext = ddConnected
    ? {
        driverDost: {
          token: options.driverDostToken as string,
          uid: ddIdentity!.uid,
          email: ddIdentity!.email,
        },
      }
    : {};
  const systemPrompt = buildSystemPrompt({ language, knowledge, driverDostConnected: ddConnected });
  const contents = mergeHistory(messages);
  const toolCalls: string[] = [];

  for (let turn = 0; turn < 6; turn += 1) {
    const modelContent = await geminiGenerate(env, systemPrompt, contents);
    const calls = modelContent.parts.filter((part) => part.functionCall);
    const textParts = modelContent.parts
      .filter((part) => typeof part.text === 'string')
      .map((part) => part.text ?? '')
      .join('\n')
      .trim();

    if (calls.length === 0) {
      if (!textParts) throw new AiRequestError('Gemini returned an empty reply.', 502);
      return { text: textParts, toolCalls };
    }

    contents.push({ role: 'model', parts: modelContent.parts });

    const responseParts: GeminiPart[] = [];
    for (const part of calls) {
      const call = part.functionCall!;
      const name = call.name;
      toolCalls.push(name);
      let result: unknown;
      try {
        result = await executeTool(env.DB, name, call.args ?? {}, toolContext);
      } catch (error) {
        result = {
          ok: false,
          error: error instanceof Error ? error.message : 'Tool failed.',
        };
      }
      const response =
        result && typeof result === 'object'
          ? (result as Record<string, unknown>)
          : { ok: true, result };
      responseParts.push({
        functionResponse: {
          name,
          response,
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });

    if (turn === 5) {
      return {
        text:
          textParts ||
          'I have saved the details. Ask me to list them any time. Remember: only you decide freight rates.',
        toolCalls,
      };
    }
  }

  throw new AiRequestError('Munshi could not complete the request.', 502);
}

export { RATE_SAFETY_RULE };
