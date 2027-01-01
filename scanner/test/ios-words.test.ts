import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the iOS app does not promise a nightly scan or a check by Claude it does not do (#388)', () => {
  const dir = new URL('../../ios/BorderlessPulse/', import.meta.url);
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift'));
  assert.ok(files.length > 10);
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(text, /nightly|every night|checked by Claude|Not scored yet|scored against your profile/i, f);
  }
});
