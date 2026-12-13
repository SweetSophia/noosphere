export interface NoosphereMemoryConfig {
    baseUrl?: string;
    /** Default API key. OpenClaw resolves SecretRef inputs before plugin execution. */
    apiKey?: string | {
        value?: string;
    } | SecretRefInput;
    /**
     * Per-agent API key map. Agent IDs are keys, API keys are values.
     * Takes precedence over `apiKey` for matching agents.
     * Example: { "shodan": "noo_abc...", "cylena": "noo_xyz..." }
     */
    apiKeys?: Record<string, string>;
    /**
     * Registers shared memory corpus access with the default key. Off by default
     * because some OpenClaw hosts do not pass agent identity to corpus lookups.
     */
    allowDefaultCorpusSupplement?: boolean;
    timeoutMs?: number;
}
interface SecretRefInput {
    source?: unknown;
    provider?: unknown;
    id?: unknown;
}
export interface ResolvedNoosphereMemoryConfig {
    baseUrl: string;
    /** Resolved default API key (fallback when no per-agent key matches). */
    apiKey?: string;
    /** Per-agent API key map (from config.apiKeys, not resolved from secrets). */
    apiKeys?: Record<string, string>;
    timeoutMs: number;
}
export declare class NoosphereConfigError extends Error {
    constructor(message: string);
}
export declare const DEFAULT_NOOSPHERE_BASE_URL = "http://localhost:3000";
export declare const DEFAULT_NOOSPHERE_TIMEOUT_MS = 5000;
export declare const MAX_NOOSPHERE_TIMEOUT_MS = 30000;
export declare const DEFAULT_AUTO_RECALL_TIMEOUT_MS = 1500;
export declare const MAX_AUTO_RECALL_TIMEOUT_MS = 5000;
export declare function resolveNoosphereMemoryConfig(rawConfig: unknown, env?: NodeJS.ProcessEnv, rootConfig?: unknown): ResolvedNoosphereMemoryConfig;
export declare function resolveNoosphereEndpoint(rawConfig: unknown, env: NodeJS.ProcessEnv): {
    baseUrl: string;
    timeoutMs: number;
};
/**
 * Resolve the API key for a specific agent.
 * Priority:
 *   1. NOOSPHERE_API_KEY_<AGENT_ID> env var (e.g. NOOSPHERE_API_KEY_SHODAN)
 *   2. apiKeys[agentId] from plugin config (plain text, for multi-agent setups)
 *   3. Default apiKey (host-resolved runtime value, legacy value wrapper,
 *      env.OPENCLAW_NOOSPHERE_API_KEY, or env.NOOSPHERE_API_KEY)
 */
export declare function resolveApiKeyForAgent(rawConfig: unknown, env?: NodeJS.ProcessEnv, rootConfig?: unknown, agentId?: string): string | undefined;
export declare function redactSecret(value: string | undefined): string | undefined;
export declare function isSecretRef(value: unknown): boolean;
export declare function readString(value: unknown): string | undefined;
export declare function readNumber(value: unknown): number | undefined;
export declare function clampTimeout(value: unknown, fallback: number, max?: number): number;
export declare function readBoolean(value: unknown): boolean | undefined;
export declare function readStringArray(value: unknown): string[] | undefined;
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export {};
//# sourceMappingURL=config.d.ts.map