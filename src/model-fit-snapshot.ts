import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { errorText, fail, isNodeError, isThinkingLevel, object } from "./utils.js";

/**
 * Pi Model Fit selection snapshot consumption (ratified #380, option C+D).
 *
 * Pi Model Fit remains the sole model/effort/eligibility authority. This module
 * only reads its structured snapshot (produced by pi-model-fit preflight) at
 * role resolution: it never selects, probes, or reserves quota itself. A
 * missing file means "no snapshot configured" and preserves legacy alias
 * resolution; a present-but-stale/malformed/ineligible snapshot fails closed.
 *
 * Managed mode is opt-in via the explicit `modelFitSnapshot.required: true`
 * settings marker (legacy default: unset). In managed mode a missing
 * snapshot or role entry, any entitlement other than PASS, and any explicit
 * model/effort override without a PASS entry all fail closed. Consumer TTL
 * may only shorten producer validity (snapshot ttlMs / expiresAt bound):
 * the effective bound is min(consumer ttl, snapshot ttl, expiry bound).
 */
export const MODEL_FIT_SNAPSHOT_SCHEMA_VERSION = 1;
export const DEFAULT_MODEL_FIT_TTL_MS = 15 * 60 * 1000;

export interface ModelFitRoleSelection {
  // Null provider/model is the typed negative entry (eligible: false) a
  // producer emits when no route is authorized; it fails closed with reason.
  provider: string | null;
  model: string | null;
  effort?: string;
  eligible: boolean;
  entitlement?: string;
  reason?: string;
}

export interface ModelFitSnapshot {
  schemaVersion: number;
  generatedAt: string;
  expiresAt?: string;
  ttlMs?: number;
  roles: Readonly<Record<string, ModelFitRoleSelection>>;
}

/** Extension-registered providers whose registration must ride along in the child loadout, keyed by canonical provider id. */
export const PROVIDER_EXTENSION_PATTERNS: Readonly<Record<string, string>> = {
  cliproxyapi: "**/pi-cliproxyapi-provider/extensions/index.ts",
};

export function providerExtensionFor(provider: string): string | undefined {
  return PROVIDER_EXTENSION_PATTERNS[provider];
}

export function defaultModelFitSnapshotPath(agentDir = getAgentDir()): string {
  return join(agentDir, "pi-model-fit", "snapshot.json");
}

interface ProducerSnapshotShape { version: number; generatedAt: string; expiresAt?: string; matrix: Record<string, unknown> }

function snapshotTimeMs(value: unknown, path: string, field: string): number {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) fail("INVALID_SETTINGS", `${path}: model-fit snapshot ${field} must be an ISO timestamp`);
  return Date.parse(value);
}

function generatedAtMs(value: unknown, path: string): number {
  const ms = snapshotTimeMs(value, path, "generatedAt");
  if (ms > Date.now()) fail("INVALID_SETTINGS", `${path}: model-fit snapshot generatedAt ${String(value)} is in the future`);
  return ms;
}

function validatedExpiresAt(value: unknown, generatedMs: number, path: string): string | undefined {
  if (value === undefined) return undefined;
  const ms = snapshotTimeMs(value, path, "expiresAt");
  if (ms <= generatedMs) fail("INVALID_SETTINGS", `${path}: model-fit snapshot expiresAt must be after generatedAt`);
  return value as string;
}

function isProducerSnapshot(raw: Record<string, unknown>): boolean {
  return raw.version === MODEL_FIT_SNAPSHOT_SCHEMA_VERSION && object(raw.matrix);
}

/**
 * Derive per-role selections from the canonical Pi Model Fit preflight
 * snapshot shape ({version, generatedAt, expiresAt, providers, models,
 * matrix}), using the producer's own role→group binding file
 * (pi-ha-role-groups.json, see pi-model-fit role-routes.mjs). Reachability
 * in the producer matrix is catalog visibility, not entitlement proof;
 * entries therefore carry no entitlement claim.
 */
function deriveRolesFromProducer(raw: ProducerSnapshotShape, path: string, roleGroupsPath: string): Record<string, ModelFitRoleSelection> {
  let roleGroups: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(readFileSync(roleGroupsPath, "utf8"));
    if (!object(parsed) || !object(parsed.roleGroups)) fail("INVALID_SETTINGS", `${roleGroupsPath}: role-groups file must carry a roleGroups object`);
    roleGroups = parsed.roleGroups;
  } catch (error) {
    // A present producer snapshot with a missing/broken binding must fail
    // closed, not silently derive zero roles and fall back to static aliases.
    if (isNodeError(error, "ENOENT")) fail("CONFIG_ERROR", `${roleGroupsPath}: role-groups file is required to consume a producer snapshot; falling back to static aliases is refused`);
    throw error;
  }
  const roles: Record<string, ModelFitRoleSelection> = {};
  for (const [role, groupId] of Object.entries(roleGroups)) {
    if (typeof groupId !== "string") continue;
    const group = raw.matrix[groupId];
    if (!object(group)) fail("INVALID_SETTINGS", `${path}: producer snapshot matrix group ${groupId} must be an object`);
    const selected = object(group.selected) ? group.selected : undefined;
    if (group.state === "ready" && selected && typeof selected.provider === "string" && selected.provider && typeof selected.model === "string" && selected.model) {
      // Reachability is not entitlement: only a producer-emitted string
      // verdict counts; otherwise entitlement stays UNKNOWN and the
      // consumer fails closed at resolution time.
      roles[role] = { provider: selected.provider, model: selected.model, ...(typeof selected.effort === "string" ? { effort: selected.effort } : {}), eligible: true, entitlement: typeof selected.entitlement === "string" && selected.entitlement ? selected.entitlement : "UNKNOWN" };
    } else {
      roles[role] = { provider: null, model: null, eligible: false, ...(typeof selected?.entitlement === "string" && selected.entitlement ? { entitlement: selected.entitlement } : {}), reason: `group ${groupId} state ${String(group.state)}` };
    }
  }
  return roles;
}

function parseSnapshot(raw: unknown, path: string, roleGroupsPath: string): ModelFitSnapshot {
  if (!object(raw)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot must be an object`);
  if (isProducerSnapshot(raw)) {
    const generatedMs = generatedAtMs(raw.generatedAt, path);
    const producer = raw as unknown as ProducerSnapshotShape;
    const expiresAt = validatedExpiresAt(producer.expiresAt, generatedMs, path);
    return { schemaVersion: MODEL_FIT_SNAPSHOT_SCHEMA_VERSION, generatedAt: producer.generatedAt, ...(expiresAt === undefined ? {} : { expiresAt, ttlMs: Date.parse(expiresAt) - generatedMs }), roles: deriveRolesFromProducer(producer, path, roleGroupsPath) };
  }
  if (raw.schemaVersion !== MODEL_FIT_SNAPSHOT_SCHEMA_VERSION) fail("INVALID_SETTINGS", `${path}: unsupported model-fit snapshot schemaVersion ${String(raw.schemaVersion)} (expected ${MODEL_FIT_SNAPSHOT_SCHEMA_VERSION})`);
  const generatedMs = generatedAtMs(raw.generatedAt, path);
  const expiresAt = validatedExpiresAt(raw.expiresAt, generatedMs, path);
  if (raw.ttlMs !== undefined && (typeof raw.ttlMs !== "number" || !Number.isFinite(raw.ttlMs) || raw.ttlMs <= 0)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot ttlMs must be a positive number`);
  if (!object(raw.roles)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot roles must be an object`);
  const expiryTtlMs = expiresAt === undefined ? undefined : Date.parse(expiresAt) - generatedMs;
  const ttlMs = typeof raw.ttlMs === "number" && expiryTtlMs !== undefined ? Math.min(raw.ttlMs, expiryTtlMs) : raw.ttlMs ?? expiryTtlMs;
  const roles: Record<string, ModelFitRoleSelection> = {};
  for (const [role, entry] of Object.entries(raw.roles)) {
    if (!object(entry) || typeof entry.eligible !== "boolean") fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role} must carry provider, model, and eligible`);
    for (const field of ["effort", "entitlement", "reason"] as const) if (entry[field] !== undefined && entry[field] !== null && typeof entry[field] !== "string") fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role}.${field} must be a string`);
    const validTarget = (value: unknown): value is string => typeof value === "string" && value.length > 0;
    // Typed negative entries carry null provider/model; positive entries require real targets.
    if (entry.eligible ? !(validTarget(entry.provider) && validTarget(entry.model)) : !(entry.provider === null || entry.provider === undefined || typeof entry.provider === "string") || !(entry.model === null || entry.model === undefined || typeof entry.model === "string")) fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role} must carry provider, model, and eligible`);
    roles[role] = {
      provider: entry.provider === undefined ? null : entry.provider as string | null,
      model: entry.model === undefined ? null : entry.model as string | null,
      eligible: entry.eligible,
      ...(typeof entry.effort === "string" ? { effort: entry.effort } : {}),
      ...(typeof entry.entitlement === "string" ? { entitlement: entry.entitlement } : {}),
      ...(typeof entry.reason === "string" ? { reason: entry.reason } : {}),
    };
  }
  return { schemaVersion: MODEL_FIT_SNAPSHOT_SCHEMA_VERSION, generatedAt: raw.generatedAt as string, ...(expiresAt === undefined ? {} : { expiresAt }), ...(typeof ttlMs === "number" ? { ttlMs } : {}), roles };
}

export function loadModelFitSnapshot(path: string, ttlOverrideMs?: number, roleGroupsPath: string = join(getAgentDir(), "pi-ha-role-groups.json"), managed = false): ModelFitSnapshot | undefined {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, "utf8")); }
  catch (error) {
    if (isNodeError(error, "ENOENT")) {
      if (managed) fail("CONFIG_ERROR", `${path}: model-fit snapshot is required in managed mode; refresh it via Pi Model Fit preflight instead of falling back to a static alias`);
      return undefined;
    }
    fail("INVALID_SETTINGS", `${path}: ${errorText(error)}`);
  }
  const snapshot = parseSnapshot(raw, path, roleGroupsPath);
  const generatedMs = Date.parse(snapshot.generatedAt);
  // Consumer TTL may only shorten producer validity: never extend past the
  // snapshot ttlMs, its expiresAt bound, or the default bound.
  const producerBoundMs = snapshot.ttlMs ?? (snapshot.expiresAt === undefined ? DEFAULT_MODEL_FIT_TTL_MS : Date.parse(snapshot.expiresAt) - generatedMs);
  const expiryBoundMs = snapshot.expiresAt === undefined ? producerBoundMs : Date.parse(snapshot.expiresAt) - generatedMs;
  const ttlMs = Math.min(ttlOverrideMs ?? Number.POSITIVE_INFINITY, producerBoundMs, expiryBoundMs);
  if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs <= 0) fail("INVALID_SETTINGS", `${path}: model-fit snapshot ttlMs must be a positive number`);
  if (Date.now() - generatedMs > ttlMs) fail("CONFIG_ERROR", `${path}: model-fit snapshot is stale (generatedAt ${snapshot.generatedAt}, ttl ${String(ttlMs)}ms); refresh it via Pi Model Fit preflight instead of falling back to a static alias`);
  return snapshot;
}

/**
 * The snapshot's model reference for a role, or undefined when the snapshot
 * carries no entry for it (legacy alias resolution then applies). An entry
 * that is ineligible or UNKNOWN-entitlement fails closed.
 */
export function snapshotModelForRole(snapshot: ModelFitSnapshot | undefined, role: string, path: string, managed = false): string | undefined {
  const entry = snapshot?.roles[role];
  if (entry === undefined) {
    if (managed) fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot has no entry for role ${role}; managed mode refuses the static alias fallback`);
    return undefined;
  }
  if (entry.eligible !== true) fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot marks role ${role} ineligible${entry.reason ? `: ${entry.reason}` : ""}`);
  if (managed) {
    if (entry.entitlement !== "PASS") fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot role ${role} entitlement ${entry.entitlement ?? "absent"} is not PASS; not eligible for execution`);
  } else if (entry.entitlement === "UNKNOWN") fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot role ${role} has UNKNOWN entitlement; not eligible for execution`);
  if (!entry.provider || !entry.model) fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot role ${role} is eligible but carries no provider/model${entry.reason ? `: ${entry.reason}` : ""}`);
  if (entry.effort !== undefined && !isThinkingLevel(entry.effort)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role} effort is not a thinking level: ${String(entry.effort)}`);
  // Effort is optional: producer matrix entries may carry none (route has no
  // suffix); resolveRole skips assertModelThinking for snapshot models.
  return entry.effort === undefined ? `${entry.provider}/${entry.model}` : `${entry.provider}/${entry.model}:${entry.effort}`;
}
