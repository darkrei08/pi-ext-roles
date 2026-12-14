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
 */
export const MODEL_FIT_SNAPSHOT_SCHEMA_VERSION = 1;
export const DEFAULT_MODEL_FIT_TTL_MS = 15 * 60 * 1000;

export interface ModelFitRoleSelection {
  provider: string;
  model: string;
  effort?: string;
  eligible: boolean;
  entitlement?: string;
  reason?: string;
}

export interface ModelFitSnapshot {
  schemaVersion: number;
  generatedAt: string;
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

function parseSnapshot(raw: unknown, path: string): ModelFitSnapshot {
  if (!object(raw)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot must be an object`);
  if (raw.schemaVersion !== MODEL_FIT_SNAPSHOT_SCHEMA_VERSION) fail("INVALID_SETTINGS", `${path}: unsupported model-fit snapshot schemaVersion ${String(raw.schemaVersion)} (expected ${MODEL_FIT_SNAPSHOT_SCHEMA_VERSION})`);
  if (typeof raw.generatedAt !== "string" || Number.isNaN(Date.parse(raw.generatedAt))) fail("INVALID_SETTINGS", `${path}: model-fit snapshot generatedAt must be an ISO timestamp`);
  if (raw.ttlMs !== undefined && (typeof raw.ttlMs !== "number" || !Number.isFinite(raw.ttlMs) || raw.ttlMs <= 0)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot ttlMs must be a positive number`);
  if (!object(raw.roles)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot roles must be an object`);
  const roles: Record<string, ModelFitRoleSelection> = {};
  for (const [role, entry] of Object.entries(raw.roles)) {
    if (!object(entry) || typeof entry.provider !== "string" || !entry.provider || typeof entry.model !== "string" || !entry.model || typeof entry.eligible !== "boolean") fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role} must carry provider, model, and eligible`);
    roles[role] = entry as unknown as ModelFitRoleSelection;
  }
  return { schemaVersion: MODEL_FIT_SNAPSHOT_SCHEMA_VERSION, generatedAt: raw.generatedAt, ...(typeof raw.ttlMs === "number" ? { ttlMs: raw.ttlMs } : {}), roles };
}

export function loadModelFitSnapshot(path: string, ttlOverrideMs?: number): ModelFitSnapshot | undefined {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, "utf8")); }
  catch (error) {
    if (isNodeError(error, "ENOENT")) return undefined;
    fail("INVALID_SETTINGS", `${path}: ${errorText(error)}`);
  }
  const snapshot = parseSnapshot(raw, path);
  const ttlMs = ttlOverrideMs ?? snapshot.ttlMs ?? DEFAULT_MODEL_FIT_TTL_MS;
  if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs <= 0) fail("INVALID_SETTINGS", `${path}: model-fit snapshot ttlMs must be a positive number`);
  if (Date.now() - Date.parse(snapshot.generatedAt) > ttlMs) fail("CONFIG_ERROR", `${path}: model-fit snapshot is stale (generatedAt ${snapshot.generatedAt}, ttl ${String(ttlMs)}ms); refresh it via Pi Model Fit preflight instead of falling back to a static alias`);
  return snapshot;
}

/**
 * The snapshot's model reference for a role, or undefined when the snapshot
 * carries no entry for it (legacy alias resolution then applies). An entry
 * that is ineligible or UNKNOWN-entitlement fails closed.
 */
export function snapshotModelForRole(snapshot: ModelFitSnapshot | undefined, role: string, path: string): string | undefined {
  const entry = snapshot?.roles[role];
  if (entry === undefined) return undefined;
  if (entry.eligible !== true) fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot marks role ${role} ineligible${entry.reason ? `: ${entry.reason}` : ""}`);
  if (entry.entitlement === "UNKNOWN") fail("CONFIG_ERROR", `${path}: Pi Model Fit snapshot role ${role} has UNKNOWN entitlement; not eligible for execution`);
  // Physical model references in this codebase must carry :thinking
  // (assertModelThinking); a snapshot entry without effort is malformed.
  if (!isThinkingLevel(entry.effort)) fail("INVALID_SETTINGS", `${path}: model-fit snapshot role ${role} effort is not a thinking level: ${String(entry.effort)}`);
  return `${entry.provider}/${entry.model}:${entry.effort}`;
}
