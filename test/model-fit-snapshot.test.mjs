import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSettings, resolveRole } from '../dist/index.js';
import { put } from './helpers.mjs';

function fixture(t) { const dir = mkdtempSync(join(tmpdir(), 'pi-role-modelfit-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return { cwd: join(dir, 'project'), agentDir: join(dir, 'agent'), dir }; }
function snapshotFile(f, overrides = {}) {
  const body = { schemaVersion: 1, generatedAt: new Date().toISOString(), roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', effort: 'high', eligible: true } }, ...overrides };
  return put(join(f.dir, 'snapshot.json'), typeof body === 'string' ? body : JSON.stringify(body));
}
const base = (f, extra = {}) => ({ ...f, definition: { prompt: '', model: 'reviewer-model' }, modelAliases: { 'reviewer-model': 'cliproxyapi/gemini-4-hydrogen-xhigh' }, knownModels: new Set(['cliproxyapi/gpt-5.6-luna', 'cliproxyapi/gemini-4-hydrogen-xhigh', 'opencode-go/deepseek-v4.1-flash']), ...extra });

test('valid fresh snapshot outranks the role alias and carries the provider capability', t => {
  const f = fixture(t);
  const r = resolveRole('reviewer', base(f, { modelFitSnapshotPath: snapshotFile(f) }));
  assert.deepEqual(r.model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'high' });
  assert.equal(r.providerExtension, '**/pi-cliproxyapi-provider/extensions/index.ts');
});

test('native provider snapshot entry carries no provider extension', t => {
  const f = fixture(t);
  const path = snapshotFile(f, { roles: { reviewer: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'low', eligible: true } } });
  const r = resolveRole('reviewer', base(f, { modelFitSnapshotPath: path }));
  assert.deepEqual(r.model, { provider: 'opencode-go', model: 'deepseek-v4.1-flash', thinking: 'low' });
  assert.equal(r.providerExtension, undefined);
});

test('stale snapshot fails closed instead of falling back to the static alias', t => {
  const f = fixture(t);
  const path = snapshotFile(f, { generatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString() });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: path })), e => e.code === 'CONFIG_ERROR' && /stale/.test(e.message));
});

test('malformed and unsupported snapshots fail closed', t => {
  const f = fixture(t);
  const bad = put(join(f.dir, 'bad.json'), '{not json');
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: bad })), e => e.code === 'INVALID_SETTINGS');
  const v2 = snapshotFile(f, { schemaVersion: 2 });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: v2 })), e => e.code === 'INVALID_SETTINGS' && /schemaVersion/.test(e.message));
});

test('ineligible and UNKNOWN-entitlement entries fail closed', t => {
  const f = fixture(t);
  const ineligible = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', eligible: false, reason: 'quota exhausted' } } });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: ineligible })), e => e.code === 'CONFIG_ERROR' && /ineligible/.test(e.message));
  const unknown = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gemini-4-hydrogen-xhigh', eligible: true, entitlement: 'UNKNOWN' } } });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: unknown })), e => e.code === 'CONFIG_ERROR' && /UNKNOWN entitlement/.test(e.message));
});

test('missing snapshot file preserves legacy alias resolution', t => {
  const f = fixture(t);
  const r = resolveRole('reviewer', base(f, { modelFitSnapshotPath: join(f.dir, 'absent.json') }));
  assert.deepEqual(r.model, { provider: 'cliproxyapi', model: 'gemini-4-hydrogen-xhigh' });
  assert.equal(r.providerExtension, '**/pi-cliproxyapi-provider/extensions/index.ts');
});

test('explicit call model outranks the snapshot; invalid explicit models stay rejected', t => {
  const f = fixture(t);
  const path = snapshotFile(f);
  const r = resolveRole('reviewer', base(f, { modelFitSnapshotPath: path, model: 'opencode-go/deepseek-v4.1-flash:high' }));
  assert.deepEqual(r.model, { provider: 'opencode-go', model: 'deepseek-v4.1-flash', thinking: 'high' });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: path, model: 'nope' })), e => e.code === 'UNKNOWN_MODEL');
});

test('verifier and developer roles resolve from the same snapshot', t => {
  const f = fixture(t);
  const path = snapshotFile(f, { roles: { verifier: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', effort: 'medium', eligible: true }, developer: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'high', eligible: true } } });
  assert.deepEqual(resolveRole('verifier', base(f, { modelFitSnapshotPath: path })).model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'medium' });
  assert.deepEqual(resolveRole('developer', base(f, { modelFitSnapshotPath: path })).model, { provider: 'opencode-go', model: 'deepseek-v4.1-flash', thinking: 'high' });
});

test('real producer preflight shape derives role selections via role-groups', t => {
  const f = fixture(t);
  const groupsPath = put(join(f.dir, 'pi-ha-role-groups.json'), JSON.stringify({ roleGroups: { reviewer: 'control', verifier: 'control', developer: 'authoring' } }));
  const producer = { version: 1, generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(), probe: { status: 'ok' }, providers: [], models: [], matrix: { control: { name: 'control', state: 'ready', selected: { route: 'cliproxyapi/gpt-5.6-luna:high', id: 'cliproxyapi/gpt-5.6-luna', provider: 'cliproxyapi', model: 'gpt-5.6-luna', effort: 'high', entitlement: 'INCLUDED', state: 'reachable' }, entries: [] }, authoring: { name: 'authoring', state: 'blocked', selected: null, entries: [] } } };
  const path = put(join(f.dir, 'preflight.json'), JSON.stringify(producer));
  const reviewer = resolveRole('reviewer', base(f, { modelFitSnapshotPath: path, modelFitSnapshotRoleGroupsPath: groupsPath }));
  assert.deepEqual(reviewer.model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'high' });
  assert.equal(reviewer.providerExtension, '**/pi-cliproxyapi-provider/extensions/index.ts');
  assert.throws(() => resolveRole('developer', base(f, { modelFitSnapshotPath: path, modelFitSnapshotRoleGroupsPath: groupsPath })), e => e.code === 'CONFIG_ERROR' && /ineligible/.test(e.message));
  // Reachability without a producer entitlement verdict fails closed.
  const noEntitlement = put(join(f.dir, 'preflight-noent.json'), JSON.stringify({ ...producer, matrix: { control: { ...producer.matrix.control, selected: { ...producer.matrix.control.selected, entitlement: undefined } }, authoring: producer.matrix.authoring } }));
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: noEntitlement, modelFitSnapshotRoleGroupsPath: groupsPath })), e => e.code === 'CONFIG_ERROR' && /UNKNOWN entitlement/.test(e.message));
  // Missing role-groups binding for a present producer snapshot fails closed.
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: path, modelFitSnapshotRoleGroupsPath: join(f.dir, 'absent-groups.json') })), e => e.code === 'CONFIG_ERROR' && /role-groups/.test(e.message));
});

test('settings accept modelFitSnapshot and reject unknown subkeys', t => {
  const f = fixture(t);
  const ok = put(join(f.dir, 'settings.json'), JSON.stringify({ modelFitSnapshot: { path: '/tmp/snapshot.json', ttlMs: 60000 } }));
  assert.deepEqual(loadSettings(ok).modelFitSnapshot, { path: '/tmp/snapshot.json', ttlMs: 60000 });
  const bad = put(join(f.dir, 'settings-bad.json'), JSON.stringify({ modelFitSnapshot: { bogus: true } }));
  assert.throws(() => loadSettings(bad), e => e.code === 'INVALID_SETTINGS');
});
