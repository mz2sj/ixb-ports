import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import * as lib from '../lib.mjs';

test('controller credentials survive restart and differ across installations', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ixb-key-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'controller.key');
  const key = lib.controllerKey(file);
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(lib.controllerKey(file), key);
  assert.notEqual(lib.controllerKey(path.join(dir, 'other.key')), key);
  assert.equal(YAML.parse(lib.buildRuntime([], key)).secret, key);
});

test('migration preserves existing listeners and proxy credentials', () => {
  const old = { secret: 'legacy', listeners: [{ port: 42229 }], proxies: [{ password: 'fixture' }] };
  const updated = lib.rotateRuntime(YAML.stringify(old), 'new-key');
  assert.deepEqual(YAML.parse(updated), { ...old, secret: 'new-key' });
  assert.equal(lib.rotateRuntime(updated, 'new-key'), null);
});
