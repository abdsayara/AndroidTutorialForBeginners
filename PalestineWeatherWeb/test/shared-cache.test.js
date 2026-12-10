import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Cache } from '../server/cache.js';

const store = () => {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), set: async (k, v) => { m.set(k, JSON.stringify(v)); } };
};

test('a new instance takes a fresh answer from the shared store instead of loading again', async () => {
  const shared = store();
  const a = new Cache(await mkdtemp(path.join(tmpdir(), 'pwc-')), fetch, 100, shared);
  let loads = 0;
  const load = async () => { loads++; return { v: 1 }; };
  assert.deepEqual((await a.get('k', 60, load)).data, { v: 1 });
  await new Promise((r) => setTimeout(r, 5));
  const b = new Cache(await mkdtemp(path.join(tmpdir(), 'pwc-')), fetch, 100, shared);
  const r = await b.get('k', 60, load);
  assert.deepEqual(r.data, { v: 1 });
  assert.equal(r.stale, false);
  assert.equal(loads, 1);
});

test('an old shared answer is reloaded, and stands in (stale) when the upstream fails', async () => {
  const shared = store();
  shared.m.set('k', JSON.stringify({ data: { v: 0 }, fetchedAt: Date.now() - 3600_000 }));
  const c = new Cache(await mkdtemp(path.join(tmpdir(), 'pwc-')), fetch, 100, shared);
  assert.deepEqual((await c.get('k', 60, async () => ({ v: 2 }))).data, { v: 2 });
  const d = new Cache(await mkdtemp(path.join(tmpdir(), 'pwc-')), fetch, 100, { get: async () => ({ data: { v: 0 }, fetchedAt: 1 }), set: async () => {} });
  const r = await d.get('k', 60, async () => { throw new Error('down'); });
  assert.deepEqual(r.data, { v: 0 });
  assert.equal(r.stale, true);
});

test('a failing shared store does not break loading', async () => {
  const c = new Cache(await mkdtemp(path.join(tmpdir(), 'pwc-')), fetch, 100, { get: async () => { throw new Error('x'); }, set: () => { throw new Error('y'); } });
  assert.deepEqual((await c.get('k', 60, async () => 5)).data, 5);
});
