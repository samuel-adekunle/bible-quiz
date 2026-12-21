import { describe, expect, test } from 'bun:test';
import { matchGameRoute, parseLocation } from './router';

describe('matchGameRoute', () => {
  test('extracts and uppercases room code', () => {
    expect(matchGameRoute('/game/abcd')).toBe('ABCD');
    expect(matchGameRoute('/game/x7k2/')).toBe('X7K2');
  });

  test('decodes percent-encoded room codes', () => {
    expect(matchGameRoute('/game/a%20b')).toBe('A B');
  });

  test('falls back safely on malformed percent-encoding', () => {
    expect(matchGameRoute('/game/%E0%A4%A')).toBe('%E0%A4%A');
  });

  test('returns null for non-game routes', () => {
    expect(matchGameRoute('/')).toBeNull();
    expect(matchGameRoute('/game/')).toBeNull();
    expect(matchGameRoute('/game/abcd/extra')).toBeNull();
    expect(matchGameRoute('/unknown')).toBeNull();
  });
});

describe('parseLocation', () => {
  test('parses pathname and query string', () => {
    const loc = parseLocation('/game/ABCD?host=true&foo=bar');
    expect(loc.pathname).toBe('/game/ABCD');
    expect(loc.search).toBe('?host=true&foo=bar');
    expect(loc.searchParams.get('host')).toBe('true');
    expect(loc.searchParams.get('foo')).toBe('bar');
  });

  test('handles href without query string', () => {
    const loc = parseLocation('/game/WXYZ');
    expect(loc.pathname).toBe('/game/WXYZ');
    expect(loc.search).toBe('');
    expect(loc.searchParams.get('host')).toBeNull();
  });
});
