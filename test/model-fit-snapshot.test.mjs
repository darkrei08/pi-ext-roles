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

test('managed mode rejects a missing snapshot file', t => {
  const f = fixture(t);
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: join(f.dir, 'absent.json'), modelFitSnapshotRequired: true })), e => e.code === 'CONFIG_ERROR' && /required/.test(e.message));
});

test('managed mode rejects a missing role entry instead of falling back to the alias', t => {
  const f = fixture(t);
  const path = snapshotFile(f);
  assert.throws(() => resolveRole('developer', base(f, { modelFitSnapshotPath: path, modelFitSnapshotRequired: true })), e => e.code === 'CONFIG_ERROR' && /no entry/.test(e.message));
});

test('managed mode requires entitlement PASS (absent and non-PASS reject)', t => {
  const f = fixture(t);
  const absent = snapshotFile(f);
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: absent, modelFitSnapshotRequired: true })), e => e.code === 'CONFIG_ERROR' && /PASS/.test(e.message));
  const included = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', eligible: true, entitlement: 'INCLUDED' } } });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: included, modelFitSnapshotRequired: true })), e => e.code === 'CONFIG_ERROR' && /PASS/.test(e.message));
  const pass = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', effort: 'high', eligible: true, entitlement: 'PASS' } } });
  assert.deepEqual(resolveRole('reviewer', base(f, { modelFitSnapshotPath: pass, modelFitSnapshotRequired: true })).model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'high' });
});

test('consumer ttlMs may only shorten producer validity, never extend it', t => {
  const f = fixture(t);
  const path = snapshotFile(f, { generatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(), ttlMs: 15 * 60 * 1000 });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: path, modelFitSnapshotTtlMs: 24 * 60 * 60 * 1000 })), e => e.code === 'CONFIG_ERROR' && /stale/.test(e.message));
  const fresh = snapshotFile(f, { generatedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(), ttlMs: 15 * 60 * 1000 });
  const r = resolveRole('reviewer', base(f, { modelFitSnapshotPath: fresh, modelFitSnapshotTtlMs: 24 * 60 * 60 * 1000 }));
  assert.deepEqual(r.model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'high' });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: fresh, modelFitSnapshotTtlMs: 5 * 60 * 1000 })), e => e.code === 'CONFIG_ERROR' && /stale/.test(e.message));
});

test('future generatedAt and invalid expiry reject', t => {
  const f = fixture(t);
  const future = snapshotFile(f, { generatedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: future })), e => e.code === 'INVALID_SETTINGS' && /future/.test(e.message));
  const groupsPath = put(join(f.dir, 'pi-ha-role-groups.json'), JSON.stringify({ roleGroups: { reviewer: 'control' } }));
  const badExpiry = put(join(f.dir, 'preflight-badexpiry.json'), JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString(), matrix: { control: { state: 'ready', selected: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', entitlement: 'PASS' } } } }));
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: badExpiry, modelFitSnapshotRoleGroupsPath: groupsPath })), e => e.code === 'INVALID_SETTINGS' && /expiresAt/.test(e.message));
  const garbageExpiry = put(join(f.dir, 'preflight-garbageexpiry.json'), JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), expiresAt: 'not-a-date', matrix: {} }));
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: garbageExpiry, modelFitSnapshotRoleGroupsPath: groupsPath })), e => e.code === 'INVALID_SETTINGS' && /expiresAt/.test(e.message));
});

test('typed negative entry (null provider/model) fails closed with its recorded reason', t => {
  const f = fixture(t);
  const path = snapshotFile(f, { roles: { reviewer: { provider: null, model: null, eligible: false, entitlement: 'NONE', reason: 'quota exhausted' } } });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: path })), e => e.code === 'CONFIG_ERROR' && /ineligible/.test(e.message) && /quota exhausted/.test(e.message));
});

test('legacy unconfigured mode is unchanged (absent entitlement and missing role fall back)', t => {
  const f = fixture(t);
  const path = snapshotFile(f);
  assert.deepEqual(resolveRole('reviewer', base(f, { modelFitSnapshotPath: path })).model, { provider: 'cliproxyapi', model: 'gpt-5.6-luna', thinking: 'high' });
  assert.deepEqual(resolveRole('developer', base(f, { modelFitSnapshotPath: path })).model, { provider: 'cliproxyapi', model: 'gemini-4-hydrogen-xhigh' });
});

test('explicit override does not bypass entitlement authorization in managed mode', t => {
  const f = fixture(t);
  const included = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', eligible: true, entitlement: 'INCLUDED' } } });
  assert.throws(() => resolveRole('reviewer', base(f, { modelFitSnapshotPath: included, modelFitSnapshotRequired: true, model: 'opencode-go/deepseek-v4.1-flash:high' })), e => e.code === 'CONFIG_ERROR' && /PASS/.test(e.message));
  const pass = snapshotFile(f, { roles: { reviewer: { provider: 'cliproxyapi', model: 'gpt-5.6-luna', eligible: true, entitlement: 'PASS' } } });
  assert.deepEqual(resolveRole('reviewer', base(f, { modelFitSnapshotPath: pass, modelFitSnapshotRequired: true, model: 'opencode-go/deepseek-v4.1-flash:high' })).model, { provider: 'opencode-go', model: 'deepseek-v4.1-flash', thinking: 'high' });
});

test('settings accept modelFitSnapshot and reject unknown subkeys', t => {
  const f = fixture(t);
  const ok = put(join(f.dir, 'settings.json'), JSON.stringify({ modelFitSnapshot: { path: '/tmp/snapshot.json', ttlMs: 60000 } }));
  assert.deepEqual(loadSettings(ok).modelFitSnapshot, { path: '/tmp/snapshot.json', ttlMs: 60000 });
  const managed = put(join(f.dir, 'settings-managed.json'), JSON.stringify({ modelFitSnapshot: { required: true } }));
  assert.deepEqual(loadSettings(managed).modelFitSnapshot, { required: true });
  const badRequired = put(join(f.dir, 'settings-badrequired.json'), JSON.stringify({ modelFitSnapshot: { required: 'yes' } }));
  assert.throws(() => loadSettings(badRequired), e => e.code === 'INVALID_SETTINGS' && /required/.test(e.message));
  const bad = put(join(f.dir, 'settings-bad.json'), JSON.stringify({ modelFitSnapshot: { bogus: true } }));
  assert.throws(() => loadSettings(bad), e => e.code === 'INVALID_SETTINGS');
});
