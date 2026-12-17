import { describe, expect, it } from 'vitest';
import { dictionaries, tr } from './i18n';
import { textForSpeech } from './speech';

describe('i18n', () => {
  it('has matching keys for English, Urdu and Roman Urdu', () => {
    const enKeys = Object.keys(dictionaries.en).sort();
    expect(Object.keys(dictionaries.ur).sort()).toEqual(enKeys);
    expect(Object.keys(dictionaries.roman).sort()).toEqual(enKeys);
  });

  it('has non-empty values everywhere', () => {
    for (const dict of Object.values(dictionaries)) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim().length, `empty translation: ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('falls back to English for unknown keys', () => {
    expect(tr('ur', 'no.such.key')).toBe('no.such.key');
    expect(tr('en', 'nav.chat')).toBe('Munshi');
    expect(tr('ur', 'nav.chat')).toBe('منشی');
  });

  it('never promises rates in the translated rate rule', () => {
    expect(dictionaries.ur['settings.rateRuleBody']).toContain('کرایہ');
    expect(dictionaries.roman['settings.rateRuleBody']).toContain('rate');
  });
});

describe('textForSpeech', () => {
  it('strips markdown for natural speech', () => {
    const spoken = textForSpeech('# Heading\n\n- **First** item\n- Second item\n\n> [RATE BY OWNER]');
    expect(spoken).not.toContain('#');
    expect(spoken).not.toContain('**');
    expect(spoken).not.toContain('>');
    expect(spoken).toContain('First item');
    expect(spoken).toContain('Second item');
    expect(spoken).toContain('[RATE BY OWNER]');
  });

  it('limits very long replies', () => {
    expect(textForSpeech('a'.repeat(5000)).length).toBeLessThanOrEqual(3500);
  });
});
