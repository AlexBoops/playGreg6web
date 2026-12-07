// #2419: opt-in layout:'auto' remap cache size (?remapCache=N) and the remap-miss counter of
// tools/bench_worker_packet_decode.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { installRenderStatePackets } = require('../web/workers/render_state_packets.js');

function fakeProcessor(remapCacheLimit) {
  const proc = { device: null, ctx: null };
  if (remapCacheLimit !== undefined) proc._remapCacheLimit = remapCacheLimit;
  return proc;
}

test('remap cache limit: default 4096, worker ?remapCache=N on the processor, options win', () => {
  assert.equal(installRenderStatePackets(fakeProcessor()).remappedBindGroupCacheLimit, 4096);
  assert.equal(installRenderStatePackets(fakeProcessor(16384)).remappedBindGroupCacheLimit, 16384);
  assert.equal(
    installRenderStatePackets(fakeProcessor(16384), { remappedBindGroupCacheLimit: 8 }).remappedBindGroupCacheLimit,
    8
  );
  for (const bad of [0, -1, 1.5, '8192', null]) {
    assert.equal(installRenderStatePackets(fakeProcessor(bad)).remappedBindGroupCacheLimit, 4096, String(bad));
  }
});

const BENCH = fileURLToPath(new URL('../tools/bench_worker_packet_decode.mjs', import.meta.url));
function bench(...args) {
  const out = execFileSync(process.execPath, [BENCH, '--presents', '1', '--warmup', '1', '--scale', '0.1', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(out);
}

test('bench: explicit layouts never take the remap path', () => {
  const r = bench();
  assert.equal(r.v2Errors, 0);
  assert.deepEqual(r.remapMissesPerPresent, { total: 0, dynamic: 0, sites: {} });
});

test('bench: a remap cache smaller than the frame thrashes, a large enough one misses nothing', () => {
  // Every present replays the same frame, so once warm every miss is a capacity miss.
  const small = bench('--auto-layout', '--remap-cache', '256');
  assert.equal(small.remapCacheLimit, 256);
  assert.ok(small.remapMissesPerPresent.total > 1000, JSON.stringify(small.remapMissesPerPresent));
  assert.ok(small.remapMissesPerPresent.dynamic > 0);
  assert.ok(Object.keys(small.remapMissesPerPresent.sites).every((s) => s.startsWith('auto_remap_')));

  const large = bench('--auto-layout', '--remap-cache', '8192');
  assert.equal(large.remapCacheLimit, 8192);
  assert.equal(large.remapMissesPerPresent.total, 0);
});
