import { describe, expect, it } from 'vitest';
import { normalizeLeadStatus } from './db';
import { buildBriefingText } from './routes/api';
import { asBoolean, asNumber, asString, parseJson, truncate } from './utils';

describe('utils', () => {
  it('parses numbers safely', () => {
    expect(asNumber('42')).toBe(42);
    expect(asNumber('')).toBeNull();
    expect(asNumber('abc')).toBeNull();
    expect(asNumber(null)).toBeNull();
  });

  it('trims and caps strings', () => {
    expect(asString('  hello  ', 10)).toBe('hello');
    expect(asString('abcdefghijklmnop', 5)).toHaveLength(5);
    expect(asString(123)).toBe('');
  });

  it('parses booleans and json safely', () => {
    expect(asBoolean(true)).toBe(true);
    expect(asBoolean('true')).toBe(true);
    expect(asBoolean(0)).toBe(false);
    expect(parseJson('{"a":1}', {})).toEqual({ a: 1 });
    expect(parseJson('broken', { fallback: true })).toEqual({ fallback: true });
  });

  it('truncates with an ellipsis', () => {
    expect(truncate('hello world', 8)).toBe('hello w…');
    expect(truncate('short', 10)).toBe('short');
  });
});

describe('leads', () => {
  it('normalizes lead status', () => {
    expect(normalizeLeadStatus('quoted')).toBe('quoted');
    expect(normalizeLeadStatus('nonsense')).toBe('new');
    expect(normalizeLeadStatus(undefined)).toBe('new');
  });
});

describe('briefing', () => {
  it('mentions tasks, leads and the rate rule', () => {
    const now = Date.now();
    const text = buildBriefingText({
      counts: { tasks: 1, notes: 0, leads: 1, drafts: 0, knowledge: 7 },
      tasks: [
        {
          id: 't1',
          title: 'Call the Lahore customer',
          notes: '',
          dueAt: now,
          remindAt: null,
          status: 'open',
          priority: 'high',
          category: 'work',
          createdAt: now,
          updatedAt: now,
        },
      ],
      leads: [
        {
          id: 'l1',
          name: 'Ahmed',
          phone: '',
          origin: 'Faisalabad',
          destination: 'Karachi',
          goods: 'Textile',
          tonnage: '8',
          status: 'new',
          nextFollowUp: now,
          notes: '',
          createdAt: now,
          updatedAt: now,
        },
      ],
    });
    expect(text).toContain('Open tasks: 1');
    expect(text).toContain('Call the Lahore customer');
    expect(text).toContain('Ahmed');
    expect(text).toContain('Faisalabad → Karachi');
    expect(text).toContain('only you decide freight rates');
  });
});
