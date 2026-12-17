import { describe, expect, it } from 'vitest';
import type { Message } from '../../shared/types';
import type { Env } from '../env';
import { runAssistant } from './gemini';
import { buildSystemPrompt, formatPakistanDate, RATE_SAFETY_RULE } from './prompt';

const userMessage: Message = {
  id: 'm1',
  chatId: 'c1',
  role: 'user',
  content: 'What is pending today?',
  createdAt: Date.now(),
};

describe('system prompt', () => {
  const base = {
    language: 'en' as const,
    knowledge: [],
    currentDate: new Date('2026-12-17T10:00:00Z'),
  };

  it('always includes the strict rate rule', () => {
    for (const language of ['en', 'ur', 'roman'] as const) {
      const prompt = buildSystemPrompt({ ...base, language });
      expect(prompt).toContain(RATE_SAFETY_RULE);
      expect(prompt).toContain('[RATE BY OWNER]');
    }
  });

  it('never lets a rate be guessed', () => {
    expect(RATE_SAFETY_RULE.toLowerCase()).toContain('never');
    expect(RATE_SAFETY_RULE.toLowerCase()).toContain('only by the owner');
  });

  it('embeds retrieved knowledge entries', () => {
    const prompt = buildSystemPrompt({
      ...base,
      knowledge: [
        {
          id: 'k1',
          title: 'Fleet',
          content: 'Mazda 6-Wheeler carries 4-10 tons.',
          tags: 'fleet',
          source: 'website',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });
    expect(prompt).toContain('### Fleet (website)');
    expect(prompt).toContain('Mazda 6-Wheeler carries 4-10 tons.');
  });

  it('instructs each language', () => {
    expect(buildSystemPrompt({ ...base, language: 'en' })).toContain('clear, practical English');
    expect(buildSystemPrompt({ ...base, language: 'ur' })).toContain('اردو');
    expect(buildSystemPrompt({ ...base, language: 'roman' })).toContain('Roman Urdu');
  });

  it('formats the Pakistan date', () => {
    const formatted = formatPakistanDate(new Date('2026-12-17T20:00:00Z'));
    expect(formatted).toContain('2026');
    expect(formatted).toContain('December');
  });

  it('is clear that drafts are never sent automatically', () => {
    const prompt = buildSystemPrompt(base);
    expect(prompt).toContain('never send messages');
    expect(prompt).toContain('You draft; the owner reviews and sends');
  });
});

describe('runAssistant in local preview mode', () => {
  it('replies in the selected language without calling Gemini', async () => {
    const env = { DB: {} as D1Database, DEV_FAKE_AI: 'true' } as Env;
    const en = await runAssistant(env, [userMessage], 'en');
    expect(en.text).toContain('local preview mode');
    expect(en.toolCalls).toEqual([]);

    const ur = await runAssistant(env, [userMessage], 'ur');
    expect(ur.text).toContain('منشی');

    const roman = await runAssistant(env, [userMessage], 'roman');
    expect(roman.text).toContain('Munshi abhi local preview mode');
  });

  it('refuses to answer when there is no user message', async () => {
    const env = { DB: {} as D1Database, DEV_FAKE_AI: 'true' } as Env;
    await expect(runAssistant(env, [], 'en')).rejects.toThrow(/No user message/);
  });
});
