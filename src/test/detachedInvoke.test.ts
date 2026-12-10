import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// A backend-function call handed to a helper as a bare reference loses its client and fails in the
// browser before any request leaves. Every hand-off must go through backendInvoke.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('backend function calls keep their client', () => {
  it('never passes functions.invoke around as a bare reference', () => {
    const offenders = files('src').filter(path => path !== join('src', 'lib', 'backendInvoke.ts'))
      .filter(path => /functions\.invoke(?!\s*[(<])/.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });
  it('backendInvoke calls the function on its own client', () => {
    const source = readFileSync(join('src', 'lib', 'backendInvoke.ts'), 'utf8');
    expect(source).toMatch(/=> supabase\.functions\.invoke\(name, options\)/);
  });
});
