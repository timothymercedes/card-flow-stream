import { describe, expect, it } from 'vitest';
import { DISCOVERY_TEXT } from './discoveryText';
describe('seven supported discovery languages', () => {
  it('keeps six translated values for every English key and preserves interpolation', () => {
    for (const [key, translations] of Object.entries(DISCOVERY_TEXT)) {
      expect(translations).toHaveLength(6);
      for (const text of translations) {
        expect(text.trim().length).toBeGreaterThan(0);
        for (const variable of key.match(/{{\w+}}/g) ?? []) expect(text).toContain(variable);
      }
    }
  });
});
