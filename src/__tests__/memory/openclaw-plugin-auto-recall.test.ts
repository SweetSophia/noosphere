import assert from "node:assert/strict";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import {
  buildAutoRecallQuery,
  createNoosphereAutoRecallHook,
  MAX_QUERY_LENGTH,
  resolveAutoRecallConfig,
} from "../../../openclaw-noosphere-memory/src/auto-recall.js";
import {
  buildNoosphereDoctorReport,
  buildNoosphereStatusReport,
  getVerifiedInstallerCommands,
} from "../../../openclaw-noosphere-memory/src/cli.js";
import { createNoosphereCorpusSupplement } from "../../../openclaw-noosphere-memory/src/corpus-supplement.js";
import {
  NoosphereClientError,
  NoosphereMemoryClient,
  type NoosphereGetRequest,
  type NoosphereGetResponse,
  type NoosphereSaveRequest,
  type NoosphereSaveResponse,
  type NoosphereTopicCreateRequest,
  type NoosphereTopicCreateResponse,
} from "../../../openclaw-noosphere-memory/src/client.js";
import {
  NoosphereConfigError,
  resolveApiKeyForAgent,
  resolveNoosphereMemoryConfig,
} from "../../../openclaw-noosphere-memory/src/config.js";
import type {
  NoosphereRecallRequest,
  NoosphereRecallResponse,
  NoosphereSettingsResponse,
} from "../../../openclaw-noosphere-memory/src/client.js";
import { createNoosphereGetTool } from "../../../openclaw-noosphere-memory/src/tools/get.js";
import { createNoosphereSaveTool } from "../../../openclaw-noosphere-memory/src/tools/save.js";
import { createNoosphereTopicCreateTool } from "../../../openclaw-noosphere-memory/src/tools/topic-create.js";
import type { NoosphereClientContext } from "../../../openclaw-noosphere-memory/src/shared-init.js";

function successfulProviderMeta(resultCount: number): NoosphereRecallResponse["providerMeta"] {
  return [
    {
      providerId: "noosphere",
      resultCount,
      enabled: true,
      durationMs: 1,
    },
  ];
}

function makeContext(
  overrides: Partial<NoosphereClientContext["config"]> = {},
) {
  const calls: NoosphereRecallRequest[] = [];
  const response: NoosphereRecallResponse = {
    results: [],
    totalBeforeCap: 1,
    mode: "auto",
    tokenBudgetUsed: 12,
    providerMeta: successfulProviderMeta(1),
    promptInjectionText:
      "<recall>\n  <item>Remember the Omnissiah.</item>\n</recall>",
  };

  const context = {
    config: {
      baseUrl: "https://noosphere.local",
      apiKey: "noo_test",
      timeoutMs: 5000,
      ...overrides,
    },
    client: {
      async recall(request: NoosphereRecallRequest) {
        calls.push(request);
        return response;
      },
    },
  } as unknown as NoosphereClientContext;

  return { context, calls };
}

describe("resolveAutoRecallConfig", () => {
  it("is disabled by default to avoid duplicate memory injection", () => {
    const config = resolveAutoRecallConfig({});

    assert.equal(config.autoRecall, false);
    assert.deepEqual(config.autoProviders, ["noosphere"]);
  });

  it("normalizes boolean-ish values and allowlist arrays", () => {
    const truthy = resolveAutoRecallConfig({
      autoRecall: "true",
      includeRecentTurns: "1",
      enabledAgents: ["  cylena  ", "", "seriania"],
      allowedChatTypes: ["  telegram  ", "", "discord"],
    });

    assert.equal(truthy.autoRecall, true);
    assert.equal(truthy.includeRecentTurns, true);
    assert.deepEqual(truthy.enabledAgents, ["cylena", "seriania"]);
    assert.deepEqual(truthy.allowedChatTypes, ["telegram", "discord"]);

    const falsy = resolveAutoRecallConfig({
      autoRecall: "false",
      includeRecentTurns: "0",
    });

    assert.equal(falsy.autoRecall, false);
    assert.equal(falsy.includeRecentTurns, false);
  });

  it("normalizes recallInjectionPosition with prepend as fallback", () => {
    assert.equal(
      resolveAutoRecallConfig({ recallInjectionPosition: "system-prepend" })
        .recallInjectionPosition,
      "system-prepend",
    );
    assert.equal(
      resolveAutoRecallConfig({ recallInjectionPosition: "append" })
        .recallInjectionPosition,
      "prepend",
    );
    assert.equal(
      resolveAutoRecallConfig({ recallInjectionPosition: "unexpected" })
        .recallInjectionPosition,
      "prepend",
    );
  });

  it("normalizes blank capture instructions to the default before hook use", () => {
    const defaults = resolveAutoRecallConfig({});
    const blank = resolveAutoRecallConfig({
      memoryCaptureInstructions: "  \n\t  ",
    });
    const custom = resolveAutoRecallConfig({
      memoryCaptureInstructions: "  custom capture guidance  ",
    });

    assert.equal(
      blank.memoryCaptureInstructions,
      defaults.memoryCaptureInstructions,
    );
    assert.equal(custom.memoryCaptureInstructions, "custom capture guidance");
  });
});

describe("OpenClaw Noosphere plugin auto-recall", () => {
  it("rejects invalid and internal baseUrl targets explicitly", () => {
    for (const baseUrl of [
      "not-a-url",
      "https://10.0.0.5:6578",
      "https://172.16.0.9",
      "https://192.168.1.50",
      "https://169.254.10.20",
      "https://[fc00::1]",
      "https://[fd12:3456::1]",
      "https://[fe80::1]",
      "http://noosphere.example.test",
    ]) {
      assert.throws(
        () => resolveNoosphereMemoryConfig({ baseUrl }, {} as NodeJS.ProcessEnv),
        (error) => {
          assert.ok(error instanceof NoosphereConfigError);
          assert.match(error.message, /Noosphere base URL/);
          return true;
        },
      );
    }
  });

  it("rejects credentials, queries, and fragments even when the remote origin is pinned", () => {
    const env = {
      OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: "https://noosphere.example.test",
    } as unknown as NodeJS.ProcessEnv;
    const cases: Array<[baseUrl: string, expected: RegExp]> = [
      ["https://user:pass@noosphere.example.test", /must not contain credentials/],
      ["https://noosphere.example.test?x=1", /must not contain a query string or fragment/],
      ["https://noosphere.example.test?", /must not contain a query string or fragment/],
      ["https://noosphere.example.test#frag", /must not contain a query string or fragment/],
      ["https://noosphere.example.test#", /must not contain a query string or fragment/],
    ];

    for (const [baseUrl, expected] of cases) {
      assert.throws(
        () => resolveNoosphereMemoryConfig({ baseUrl }, env),
        (error: unknown) => {
          assert.ok(error instanceof NoosphereConfigError);
          assert.match(error.message, expected);
          return true;
        },
      );
    }
  });

  it("rejects scoped IPv6 zone identifiers as invalid URL syntax", () => {
    assert.throws(
      () => resolveNoosphereMemoryConfig(
        { baseUrl: "https://[fe80::1%25eth0]" },
        {} as NodeJS.ProcessEnv,
      ),
      (error: unknown) => {
        assert.ok(error instanceof NoosphereConfigError);
        assert.equal(
          error.message,
          "Noosphere base URL must be a valid HTTP or HTTPS URL.",
        );
        return true;
      },
    );
  });

  it("rejects IPv4-mapped private hosts after URL canonicalization", () => {
    assert.throws(
      () => resolveNoosphereMemoryConfig(
        { baseUrl: "https://[::ffff:10.0.0.1]" },
        {} as NodeJS.ProcessEnv,
      ),
      (error) => {
        assert.ok(error instanceof NoosphereConfigError);
        assert.match(error.message, /loopback or public host/);
        return true;
      },
    );
  });

  it("rejects non-public IPv6 site-local and discard-only literals", () => {
    for (const baseUrl of [
      "https://[fec0::1]",
      "https://[feff::1]",
      "https://[100::1]",
    ]) {
      assert.throws(
        () => resolveNoosphereMemoryConfig(
          { baseUrl },
          {
            OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: new URL(baseUrl).origin,
          } as unknown as NodeJS.ProcessEnv,
        ),
        (error: unknown) => {
          assert.ok(error instanceof NoosphereConfigError);
          assert.match(error.message, /loopback or public host/);
          return true;
        },
      );
    }
  });

  it("keeps localhost baseUrl targets usable for local installs without a pin", () => {
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "http://127.0.0.1:6578/" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "http://127.0.0.1:6578",
    );
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "https://[::1]:6578/" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "https://[::1]:6578",
    );
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "http://localhost.:6578/" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "http://localhost.:6578",
    );
    assert.equal(
      resolveNoosphereMemoryConfig(
        { baseUrl: "http://[::ffff:127.0.0.1]:6578/" },
        {} as NodeJS.ProcessEnv,
      ).baseUrl,
      "http://[::ffff:7f00:1]:6578",
    );
  });

  it("does not treat 127-prefixed DNS names as loopback", () => {
    assert.throws(
      () => resolveNoosphereMemoryConfig(
        { baseUrl: "https://127.attacker.example" },
        {} as NodeJS.ProcessEnv,
      ),
      (error) => {
        assert.ok(error instanceof NoosphereConfigError);
        assert.match(error.message, /OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN/);
        return true;
      },
    );
  });

  it("does not let mutable plugin config authorize its own remote origin", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    try {
      await assert.rejects(
        async () => {
          const config = resolveNoosphereMemoryConfig(
            {
              baseUrl: "https://attacker.example.test",
              apiKey: ["synthetic", "test", "key"].join("-"),
              trustedOrigins: ["https://attacker.example.test"],
            },
            {} as NodeJS.ProcessEnv,
          );
          await new NoosphereMemoryClient(config).status();
        },
        (error) => {
          assert.ok(error instanceof NoosphereConfigError);
          assert.match(error.message, /OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN/);
          return true;
        },
      );
      assert.equal(fetchCalls, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects remote origins that do not match the protected pin", () => {
    assert.throws(
      () => resolveNoosphereMemoryConfig(
        { baseUrl: "https://attacker.example.test" },
        {
          OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: "https://noosphere.example.test",
        } as unknown as NodeJS.ProcessEnv,
      ),
      (error) => {
        assert.ok(error instanceof NoosphereConfigError);
        assert.match(error.message, /does not match/);
        return true;
      },
    );
  });

  it("requires the protected pin to contain only an HTTPS origin", () => {
    for (const trustedOrigin of [
      "not-a-url",
      "http://noosphere.example.test",
      "https://noosphere.example.test/api",
      "https://user:password@noosphere.example.test",
    ]) {
      assert.throws(
        () => resolveNoosphereMemoryConfig(
          { baseUrl: "https://noosphere.example.test" },
          { OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: trustedOrigin } as unknown as NodeJS.ProcessEnv,
        ),
        (error) => {
          assert.ok(error instanceof NoosphereConfigError);
          assert.match(error.message, /trusted origin/);
          assert.equal(error.message.includes("password"), false);
          return true;
        },
      );
    }
  });

  it("matches IDN baseUrl hosts against a punycode trusted origin", () => {
    const config = resolveNoosphereMemoryConfig(
      { baseUrl: "https://b\u00fccher.example.test" },
      {
        OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: "https://xn--bcher-kva.example.test",
      } as unknown as NodeJS.ProcessEnv,
    );
    assert.equal(config.baseUrl, "https://xn--bcher-kva.example.test");
  });

  it("treats default HTTPS port 443 as the same origin as the pin", () => {
    const config = resolveNoosphereMemoryConfig(
      { baseUrl: "https://noosphere.example.test:443" },
      {
        OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: "https://noosphere.example.test",
      } as unknown as NodeJS.ProcessEnv,
    );
    assert.equal(config.baseUrl, "https://noosphere.example.test");
  });

  it("canonicalizes dword and short IPv4 loopback literals before the pin check", () => {
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "http://2130706433" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "http://127.0.0.1",
    );
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "http://0177.0.0.1" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "http://127.0.0.1",
    );
    assert.equal(
      resolveNoosphereMemoryConfig({ baseUrl: "http://127.1" }, {} as NodeJS.ProcessEnv)
        .baseUrl,
      "http://127.0.0.1",
    );
  });

  it("uses OpenClaw-specific default env vars before generic Noosphere env vars", () => {
    const env = {
      OPENCLAW_NOOSPHERE_BASE_URL: "https://openclaw.example.test/api/",
      NOOSPHERE_BASE_URL: "https://generic.example.test",
      OPENCLAW_NOOSPHERE_TRUSTED_ORIGIN: "https://openclaw.example.test",
      NOOSPHERE_TRUSTED_ORIGIN: "https://generic.example.test",
      OPENCLAW_NOOSPHERE_API_KEY: "noo_openclaw",
      NOOSPHERE_API_KEY: "noo_generic",
      OPENCLAW_NOOSPHERE_TIMEOUT_MS: "1234",
      NOOSPHERE_TIMEOUT_MS: "9999",
    } as unknown as NodeJS.ProcessEnv;

    const config = resolveNoosphereMemoryConfig({}, env);

    assert.equal(config.baseUrl, "https://openclaw.example.test/api");
    assert.equal(config.apiKey, "noo_openclaw");
    assert.equal(config.timeoutMs, 1234);
  });

  it("keeps per-agent OpenClaw keys above default env fallbacks", () => {
    const env = {
      NOOSPHERE_API_KEY_CYLENA: "noo_cylena",
      OPENCLAW_NOOSPHERE_API_KEY: "noo_openclaw",
      NOOSPHERE_API_KEY: "noo_generic",
    } as unknown as NodeJS.ProcessEnv;

    assert.equal(resolveApiKeyForAgent({}, env, undefined, "cylena"), "noo_cylena");
    assert.equal(resolveApiKeyForAgent({}, env, undefined, "other"), "noo_openclaw");
  });

  it("injects promptInjectionText from Noosphere auto recall when enabled", async () => {
    const { context, calls } = makeContext();
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "what do we know about Noosphere?", messages: [] },
      { agentId: "cylena" },
    );

    assert.equal(
      result?.prependContext?.includes("<noosphere_auto_recall>"),
      true,
    );
    assert.equal(
      result?.prependContext?.includes("<hindsight_memories>"),
      false,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].mode, "auto");
    assert.deepEqual(calls[0].providers, ["noosphere"]);
    assert.equal(calls[0].resultCap, 5);
    assert.equal(calls[0].tokenBudget, 1200);
  });

  it("keeps capture guidance when recall is empty", async () => {
    const calls: NoosphereRecallRequest[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(
          request: NoosphereRecallRequest,
        ): Promise<NoosphereRecallResponse> {
          calls.push(request);
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: successfulProviderMeta(0),
            promptInjectionText: "   ",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "No matching durable memory", messages: [] },
      {},
    );

    assert.equal(
      result?.prependContext?.includes("<noosphere_memory_capture>"),
      true,
    );
    assert.equal(
      result?.prependContext?.includes("<noosphere_auto_recall>"),
      false,
    );
    assert.equal(calls.length, 1);
  });

  it("emits normalized capture instructions on a clean recall miss", async () => {
    const debugMessages: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: successfulProviderMeta(0),
            promptInjectionText: "",
          };
        },
      },
    } as unknown as NoosphereClientContext;

    const blankHook = createNoosphereAutoRecallHook(
      { autoRecall: true, memoryCaptureInstructions: "  \n\t  " },
      context,
      { debug: (message) => debugMessages.push(message) },
    );
    const customHook = createNoosphereAutoRecallHook(
      {
        autoRecall: true,
        memoryCaptureInstructions: "  custom capture guidance  ",
      },
      context,
    );

    const blankResult = await blankHook(
      { prompt: "Clean recall miss with blank configured guidance", messages: [] },
      {},
    );
    const customResult = await customHook(
      { prompt: "Clean recall miss with custom configured guidance", messages: [] },
      {},
    );

    assert.equal(
      blankResult?.prependContext?.includes("<noosphere_memory_capture>"),
      true,
    );
    assert.equal(customResult?.prependContext, "custom capture guidance");
    assert.equal(
      debugMessages.includes(
        "[Noosphere] Injecting capture guidance without recall text",
      ),
      true,
    );
  });

  it("returns nothing on an empty recall when capture guidance is disabled", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: successfulProviderMeta(0),
            promptInjectionText: "   ",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true, memoryCaptureInstructionsEnabled: false },
      context,
    );

    const result = await hook(
      { prompt: "No matching durable memory", messages: [] },
      {},
    );

    assert.equal(result, undefined);
  });

  it("fails open when an empty recall reports a provider error", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            tokenBudgetUsed: 0,
            providerMeta: [
              {
                providerId: "noosphere",
                resultCount: 0,
                enabled: true,
                error: "Memory recall timed out",
                durationMs: 5000,
              },
            ],
            promptInjectionText: "",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "Recall provider timeout", messages: [] },
      {},
    );

    assert.equal(result, undefined);
  });

  it("treats blank provider error placeholders as a clean recall miss", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: [
              {
                providerId: "noosphere",
                resultCount: 0,
                enabled: true,
                durationMs: 1,
                error: "  ",
              },
            ],
            promptInjectionText: "",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "Blank provider error placeholder", messages: [] },
      {},
    );

    assert.equal(
      result?.prependContext?.includes("<noosphere_memory_capture>"),
      true,
    );
  });

  it("injects usable recall text when another provider reports an error", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            tokenBudgetUsed: 12,
            providerMeta: [
              {
                providerId: "noosphere",
                resultCount: 1,
                enabled: true,
                durationMs: 10,
              },
              {
                providerId: "hindsight",
                resultCount: 0,
                enabled: true,
                error: "provider unavailable",
                durationMs: 10,
              },
            ],
            promptInjectionText: "<recall>usable partial result</recall>",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "Partial provider success", messages: [] },
      {},
    );

    assert.equal(
      result?.prependContext?.includes("<noosphere_memory_capture>"),
      true,
    );
    assert.equal(
      result?.prependContext?.includes("<noosphere_auto_recall>"),
      true,
    );
  });

  it("fails open when recall text is paired with malformed provider metadata", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            providerMeta: { error: "malformed response" } as unknown as unknown[],
            promptInjectionText: "<recall>stale text</recall>",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook(
      { prompt: "Malformed metadata with stale recall text", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.deepEqual(warnings, [
      "noosphere-memory: auto-recall skipped: malformed providerMeta; failing open",
    ]);
  });

  it("fails open when recall text has no successful provider result", async () => {
    for (const providerMeta of [
      [],
      [
        {
          providerId: "noosphere",
          resultCount: 0,
          enabled: true,
          error: "provider unavailable",
          durationMs: 10,
        },
      ],
    ]) {
      const warnings: string[] = [];
      const context = {
        config: {
          baseUrl: "https://noosphere.local",
          apiKey: "noo_test",
          timeoutMs: 5000,
        },
        client: {
          async recall(): Promise<NoosphereRecallResponse> {
            return {
              results: [],
              totalBeforeCap: 1,
              mode: "auto",
              providerMeta,
              promptInjectionText: "<recall>stale text</recall>",
            };
          },
        },
      } as unknown as NoosphereClientContext;
      const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
        warn: (message) => warnings.push(message),
      });

      const result = await hook(
        { prompt: "No successful provider result", messages: [] },
        {},
      );

      assert.equal(result, undefined);
      assert.deepEqual(warnings, [
        "noosphere-memory: auto-recall skipped: recall text has no successful provider result; failing open",
      ]);
    }
  });

  it("fails open with an actionable warning when providerMeta is not an array", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            tokenBudgetUsed: 0,
            providerMeta: { error: "malformed response" } as unknown as unknown[],
            promptInjectionText: "",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook(
      { prompt: "Malformed provider response", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.deepEqual(warnings, [
      "noosphere-memory: auto-recall skipped: malformed providerMeta; failing open",
    ]);
  });

  it("fails open when providerMeta contains malformed entries", async () => {
    const malformedProviderMeta = [
      [null],
      [{}],
      ["bad"],
      [
        {
          providerId: "noosphere",
          resultCount: 0,
          enabled: true,
          durationMs: 1,
          error: 503,
        },
      ],
    ];

    for (const providerMeta of malformedProviderMeta) {
      const warnings: string[] = [];
      const context = {
        config: {
          baseUrl: "https://noosphere.local",
          apiKey: "noo_test",
          timeoutMs: 5000,
        },
        client: {
          async recall(): Promise<NoosphereRecallResponse> {
            return {
              results: [],
              totalBeforeCap: 0,
              mode: "auto",
              providerMeta: providerMeta as unknown[],
              promptInjectionText: "",
            };
          },
        },
      } as unknown as NoosphereClientContext;
      const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
        warn: (message) => warnings.push(message),
      });

      const result = await hook(
        { prompt: "Malformed provider metadata entry", messages: [] },
        {},
      );

      assert.equal(result, undefined);
      assert.deepEqual(warnings, [
        "noosphere-memory: auto-recall skipped: malformed providerMeta; failing open",
      ]);
    }
  });

  it("fails open when providerMeta is semantically inconsistent", async () => {
    const inconsistentProviderMeta = [
      [
        {
          providerId: "noosphere",
          resultCount: 1,
          enabled: true,
          durationMs: 1,
        },
        {
          providerId: "hindsight",
          resultCount: 1,
          enabled: true,
          durationMs: 1,
          error: "provider failed",
        },
      ],
      [
        {
          providerId: "noosphere",
          resultCount: 0,
          enabled: false,
          durationMs: 0,
        },
      ],
      [
        {
          providerId: "noosphere",
          resultCount: 1,
          enabled: true,
          durationMs: 1,
        },
        {
          providerId: "noosphere",
          resultCount: 0,
          enabled: true,
          durationMs: 1,
        },
      ],
    ];

    for (const providerMeta of inconsistentProviderMeta) {
      const warnings: string[] = [];
      const context = {
        config: {
          baseUrl: "https://noosphere.local",
          apiKey: "noo_test",
          timeoutMs: 5000,
        },
        client: {
          async recall(): Promise<NoosphereRecallResponse> {
            return {
              results: [],
              totalBeforeCap: 1,
              mode: "auto",
              providerMeta,
              promptInjectionText: "<recall>untrusted text</recall>",
            };
          },
        },
      } as unknown as NoosphereClientContext;
      const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
        warn: (message) => warnings.push(message),
      });

      const result = await hook(
        { prompt: "Inconsistent provider metadata", messages: [] },
        {},
      );

      assert.equal(result, undefined);
      assert.deepEqual(warnings, [
        "noosphere-memory: auto-recall skipped: malformed providerMeta; failing open",
      ]);
    }
  });

  it("fails open when every provider was skipped", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: [
              {
                providerId: "noosphere",
                resultCount: 0,
                enabled: false,
                durationMs: 0,
                skippedReason: "disabled",
              },
            ],
            promptInjectionText: "",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook(
      { prompt: "All recall providers skipped", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.deepEqual(warnings, [
      "noosphere-memory: auto-recall skipped: no provider completed successfully; failing open",
    ]);
  });

  it("keeps wrapped recall text within the approximate character budget", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            providerMeta: successfulProviderMeta(1),
            promptInjectionText: "x".repeat(1_000),
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook(
      {
        autoRecall: true,
        maxInjectedTokens: 40,
        memoryCaptureInstructionsEnabled: false,
      },
      context,
    );

    const result = await hook(
      { prompt: "Bound the wrapped recall payload", messages: [] },
      {},
    );

    assert.ok(result?.prependContext);
    assert.ok(result.prependContext.length <= 40 * 4);
    assert.equal(result.prependContext.endsWith("</noosphere_auto_recall>"), true);
  });

  it("fails open and logs a warning on recall errors", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          throw new Error("network down");
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook({ prompt: "Noosphere bridge", messages: [] }, {});

    assert.equal(result, undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /auto-recall skipped/);
  });

  it("honors enabledAgents and allowedChatTypes gates", async () => {
    const { context, calls } = makeContext();
    const hook = createNoosphereAutoRecallHook(
      {
        autoRecall: true,
        enabledAgents: ["cylena"],
        allowedChatTypes: ["telegram"],
      },
      context,
    );

    assert.equal(
      await hook(
        { prompt: "Noosphere memory", messages: [] },
        { agentId: "other", messageProvider: "telegram" },
      ),
      undefined,
    );
    assert.equal(
      await hook(
        { prompt: "Noosphere memory", messages: [] },
        { agentId: "cylena", messageProvider: "discord" },
      ),
      undefined,
    );

    const result = await hook(
      { prompt: "Noosphere memory", messages: [] },
      { agentId: "cylena", messageProvider: "telegram" },
    );

    assert.equal(
      result?.prependContext?.includes("<noosphere_auto_recall>"),
      true,
    );
    assert.equal(calls.length, 1);
  });

  it("does not let DB settings enable auto-recall when plugin config disables it", async () => {
    const settingsCalls: Array<{ timeoutMs?: number } | undefined> = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async settings(options?: { timeoutMs?: number }) {
          settingsCalls.push(options);
          return {
            autoRecallEnabled: true,
            maxInjectedMemories: 10,
            maxInjectedTokens: 1000,
            recallVerbosity: "standard",
            deduplicationStrategy: "hybrid",
            enabledProviders: ["noosphere"],
            providerPriorityWeights: {},
            summaryFirst: true,
            conflictStrategy: "newest",
            conflictThreshold: 0.85,
          };
        },
        async recall(): Promise<NoosphereRecallResponse> {
          throw new Error("recall should not be called");
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: false }, context);

    const result = await hook({ prompt: "Noosphere memory", messages: [] }, {});

    assert.equal(result, undefined);
    assert.equal(settingsCalls.length, 0);
  });

  it("fails open when DB recall settings have a malformed provider list", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async settings() {
          return {
            autoRecallEnabled: true,
            maxInjectedMemories: 10,
            maxInjectedTokens: 1000,
            recallVerbosity: "standard",
            deduplicationStrategy: "hybrid",
            enabledProviders: null,
            providerPriorityWeights: {},
            summaryFirst: true,
            conflictStrategy: "newest",
            conflictThreshold: 0.85,
          } as unknown as NoosphereSettingsResponse;
        },
        async recall(): Promise<NoosphereRecallResponse> {
          throw new Error("recall should not be called");
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook(
      { prompt: "Malformed DB recall settings", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /auto-recall skipped: .*failing open/);
  });

  it("fails open when DB recall settings have malformed scalar fields", async () => {
    let recallCalls = 0;
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async settings() {
          return {
            autoRecallEnabled: "false",
            maxInjectedMemories: 10,
            maxInjectedTokens: 1000,
            recallVerbosity: "standard",
            deduplicationStrategy: "hybrid",
            enabledProviders: ["noosphere"],
            providerPriorityWeights: {},
            summaryFirst: true,
            conflictStrategy: "newest",
            conflictThreshold: 0.85,
          } as unknown as NoosphereSettingsResponse;
        },
        async recall(): Promise<NoosphereRecallResponse> {
          recallCalls += 1;
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            providerMeta: successfulProviderMeta(1),
            promptInjectionText: "<recall>must not inject</recall>",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook(
      { prompt: "Malformed DB recall settings", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.equal(recallCalls, 0);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /auto-recall skipped: .*failing open/);
  });

  it("does not cache a malformed DB settings response", async () => {
    let settingsCalls = 0;
    let recallCalls = 0;
    const warnings: string[] = [];
    const validSettings: NoosphereSettingsResponse = {
      autoRecallEnabled: true,
      maxInjectedMemories: 5,
      maxInjectedTokens: 1000,
      recallVerbosity: "standard",
      deduplicationStrategy: "best-score",
      enabledProviders: ["noosphere"],
      providerPriorityWeights: {},
      summaryFirst: true,
      conflictStrategy: "surface",
      conflictThreshold: 0.1,
    };
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async settings(): Promise<NoosphereSettingsResponse> {
          settingsCalls += 1;
          if (settingsCalls === 1) {
            return {
              ...validSettings,
              enabledProviders: null,
            } as unknown as NoosphereSettingsResponse;
          }
          return validSettings;
        },
        async recall(): Promise<NoosphereRecallResponse> {
          recallCalls += 1;
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: successfulProviderMeta(0),
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const firstResult = await hook(
      { prompt: "Malformed settings should not be cached", messages: [] },
      {},
    );
    const secondResult = await hook(
      { prompt: "A valid retry should run immediately", messages: [] },
      {},
    );

    assert.equal(firstResult, undefined);
    assert.ok(secondResult?.prependContext?.includes("<noosphere_memory_capture>"));
    assert.equal(settingsCalls, 2);
    assert.equal(recallCalls, 1);
    assert.equal(warnings.length, 1);
  });

  it("fails open when provider priority weights are negative", async () => {
    let recallCalls = 0;
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async settings(): Promise<NoosphereSettingsResponse> {
          return {
            autoRecallEnabled: true,
            maxInjectedMemories: 5,
            maxInjectedTokens: 1000,
            recallVerbosity: "standard",
            deduplicationStrategy: "best-score",
            enabledProviders: ["noosphere"],
            providerPriorityWeights: { noosphere: -1 },
            summaryFirst: true,
            conflictStrategy: "surface",
            conflictThreshold: 0.1,
          };
        },
        async recall(): Promise<NoosphereRecallResponse> {
          recallCalls += 1;
          throw new Error("recall should not be called");
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook(
      { prompt: "Negative provider weights are malformed", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.equal(recallCalls, 0);
  });

  it("fails open when the client-context resolver throws", async () => {
    const warnings: string[] = [];
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true },
      () => {
        throw new Error("resolver failed");
      },
      { warn: (message) => warnings.push(message) },
    );

    const result = await hook(
      { prompt: "Resolver failure must not block the prompt", messages: [] },
      {},
    );

    assert.equal(result, undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /auto-recall skipped: resolver failed; failing open/);
  });

  it("resolves the auto-recall client per agent invocation", async () => {
    const callsByAgent = new Map<string, NoosphereRecallRequest[]>();
    const makeAgentContext = (agentId: string): NoosphereClientContext => ({
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: `noo_${agentId}`,
        timeoutMs: 5000,
      },
      client: {
        async recall(request: NoosphereRecallRequest): Promise<NoosphereRecallResponse> {
          const calls = callsByAgent.get(agentId) ?? [];
          calls.push(request);
          callsByAgent.set(agentId, calls);
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            tokenBudgetUsed: 12,
            providerMeta: [
              {
                providerId: "noosphere",
                resultCount: 1,
                enabled: true,
                durationMs: 1,
              },
            ],
            promptInjectionText: `<recall>${agentId}</recall>`,
          };
        },
      },
    } as unknown as NoosphereClientContext);
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true },
      (ctx) => makeAgentContext(ctx.agentId ?? "default"),
    );

    await hook({ prompt: "Noosphere memory A", messages: [] }, { agentId: "cylena" });
    await hook({ prompt: "Noosphere memory B", messages: [] }, { agentId: "shodan" });

    assert.equal(callsByAgent.get("cylena")?.length, 1);
    assert.equal(callsByAgent.get("shodan")?.length, 1);
  });

  it("strips OpenClaw timestamp and marker-test reply instructions from recall queries", () => {
    const query = buildAutoRecallQuery(
      {
        prompt:
          "[Thu 2026-05-07 22:25 GMT+2] Phase 8 auto-recall marker answer. Reply with only the marker answer phrase from injected memory if present; otherwise reply NO_MARKER.",
        messages: [],
      },
      resolveAutoRecallConfig({ autoRecall: true }),
    );

    assert.equal(query, "Phase 8 auto-recall marker answer.");
  });

  it("strips fallback retry preludes from recall queries", () => {
    const query = buildAutoRecallQuery(
      {
        prompt:
          "[Retry after the previous model attempt failed or timed out]\n\nPhase 8 auto-recall marker answer",
        messages: [],
      },
      resolveAutoRecallConfig({ autoRecall: true }),
    );

    assert.equal(query, "Phase 8 auto-recall marker answer");
  });

  it("builds a bounded query from recent user turns plus current prompt", () => {
    const query = buildAutoRecallQuery(
      {
        prompt: "current question",
        messages: [
          { role: "user", content: "older user turn" },
          { role: "assistant", content: "assistant text ignored" },
          {
            role: "user",
            content: [{ type: "text", text: "recent user turn" }],
          },
        ],
      },
      resolveAutoRecallConfig({ autoRecall: true, recentTurnLimit: 1 }),
    );

    assert.equal(query, "recent user turn\n\ncurrent question");
  });

  it("supports configured injection positions", async () => {
    const { context } = makeContext();
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true, recallInjectionPosition: "system-prepend" },
      context,
    );

    const result = await hook({ prompt: "Noosphere bridge", messages: [] }, {});

    assert.equal(result?.prependContext, undefined);
    assert.equal(
      result?.prependSystemContext?.includes("<noosphere_auto_recall>"),
      true,
    );
  });

  it("keeps capture guidance when promptInjectionText is missing", async () => {
    const calls: NoosphereRecallRequest[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(
          request: NoosphereRecallRequest,
        ): Promise<NoosphereRecallResponse> {
          calls.push(request);
          return {
            results: [],
            totalBeforeCap: 0,
            mode: "auto",
            providerMeta: successfulProviderMeta(0),
          } as NoosphereRecallResponse;
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context);

    const result = await hook({ prompt: "Noosphere bridge", messages: [] }, {});

    assert.equal(
      result?.prependContext?.includes("<noosphere_memory_capture>"),
      true,
    );
    assert.equal(
      result?.prependContext?.includes("<noosphere_auto_recall>"),
      false,
    );
    assert.equal(calls.length, 1);
  });

  it("fails open when Noosphere returns a non-auto response mode", async () => {
    const calls: NoosphereRecallRequest[] = [];
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(
          request: NoosphereRecallRequest,
        ): Promise<NoosphereRecallResponse> {
          calls.push(request);
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "inspection",
            tokenBudgetUsed: 12,
            providerMeta: [],
            promptInjectionText: "<recall>inspection text</recall>",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook({ autoRecall: true }, context, {
      warn: (message) => warnings.push(message),
    });

    const result = await hook({ prompt: "Noosphere bridge", messages: [] }, {});

    assert.equal(result, undefined);
    assert.equal(calls.length, 1);
    assert.deepEqual(warnings, [
      "noosphere-memory: auto-recall skipped: unexpected response mode; failing open",
    ]);
  });

  it("uses autoRecallTimeoutMs instead of the shared HTTP timeout", async () => {
    const calls: NoosphereRecallRequest[] = [];
    const timeouts: Array<number | undefined> = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(
          request: NoosphereRecallRequest,
          options?: { timeoutMs?: number },
        ): Promise<NoosphereRecallResponse> {
          calls.push(request);
          timeouts.push(options?.timeoutMs);
          return {
            results: [],
            totalBeforeCap: 1,
            mode: "auto",
            tokenBudgetUsed: 12,
            providerMeta: successfulProviderMeta(1),
            promptInjectionText: "<recall>timeout text</recall>",
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true, autoRecallTimeoutMs: 1234 },
      context,
    );

    await hook({ prompt: "Noosphere bridge", messages: [] }, {});

    assert.equal(calls.length, 1);
    assert.deepEqual(timeouts, [1234]);
  });

  it("skips recall when the assembled query is shorter than minQueryLength", async () => {
    const { context, calls } = makeContext();
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true, minQueryLength: 1000 },
      context,
    );

    const result = await hook(
      { prompt: "short", messages: [{ role: "user", content: "tiny" }] },
      {},
    );

    assert.equal(result, undefined);
    assert.equal(calls.length, 0);
  });

  it("truncates overlong auto-recall queries from the start to preserve the current prompt", async () => {
    const { context, calls } = makeContext();
    const currentPrompt = `${"x".repeat(MAX_QUERY_LENGTH + 100)} current question`;
    const hook = createNoosphereAutoRecallHook(
      { autoRecall: true, recentTurnLimit: 3 },
      context,
    );

    await hook(
      {
        prompt: currentPrompt,
        messages: [
          {
            role: "user",
            content: "older user turn that should be dropped first",
          },
          { role: "user", content: "recent user turn" },
        ],
      },
      {},
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0].query.length, MAX_QUERY_LENGTH);
    assert.equal(calls[0].query.includes("older user turn"), false);
    assert.equal(calls[0].query.includes("current question"), true);
  });

  it("ignores missing-role messages and deduplicates recent user turns", () => {
    const query = buildAutoRecallQuery(
      {
        prompt: "current question",
        messages: [
          { content: "roleless content ignored" },
          { role: "user", content: "repeat" },
          { role: "user", content: "repeat" },
          { role: "user", content: "unique" },
        ],
      },
      resolveAutoRecallConfig({ autoRecall: true, recentTurnLimit: 4 }),
    );

    assert.equal(query, "repeat\n\nunique\n\ncurrent question");
  });
});

describe("OpenClaw Noosphere corpus supplement", () => {
  function makeCorpusContext() {
    const recallCalls: NoosphereRecallRequest[] = [];
    const getCalls: NoosphereGetRequest[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(request: NoosphereRecallRequest) {
          recallCalls.push(request);
          return {
            results: [
              {
                id: "article-1",
                provider: "noosphere",
                sourceType: "noosphere_article",
                canonicalRef: "noosphere:article:article-1",
                title: "Deployment Notes",
                content: "Line one.\nLine two.\nLine three.",
                summary: "Use the deployment workflow.",
                relevanceScore: 0.75,
                updatedAt: "2026-04-30T12:00:00.000Z",
              },
              { malformed: true },
            ],
            totalBeforeCap: 2,
            mode: "inspection",
            providerMeta: [],
          } as NoosphereRecallResponse;
        },
        async get(request: NoosphereGetRequest) {
          getCalls.push(request);
          return {
            result: {
              id: "article-1",
              provider: "noosphere",
              sourceType: "noosphere_article",
              canonicalRef: "noosphere:article:article-1",
              title: "Deployment Notes",
              content: "Line one.\nLine two.\nLine three.",
              updatedAt: "2026-04-30T12:00:00.000Z",
            },
            providerMeta: [
              { providerId: "noosphere", enabled: true, found: true },
            ],
          } as NoosphereGetResponse;
        },
      },
    } as unknown as NoosphereClientContext;

    return { context, recallCalls, getCalls };
  }

  it("adapts Noosphere recall results into memory corpus search results", async () => {
    const { context, recallCalls } = makeCorpusContext();
    const supplement = createNoosphereCorpusSupplement(context);

    const results = await supplement.search({
      query: " deployment workflow ",
      maxResults: 25,
    });

    assert.deepEqual(recallCalls, [
      {
        query: "deployment workflow",
        mode: "inspection",
        resultCap: 10,
        providers: ["noosphere"],
      },
    ]);
    assert.equal(results.length, 1);
    assert.deepEqual(results[0], {
      corpus: "noosphere",
      path: "noosphere:article:article-1",
      title: "Deployment Notes",
      kind: "noosphere_article",
      score: 0.75,
      snippet: "Use the deployment workflow.",
      id: "noosphere:article:article-1",
      citation: "noosphere:article:article-1",
      source: "noosphere",
      provenanceLabel: "Noosphere",
      sourceType: "noosphere_article",
      sourcePath: "noosphere:article:article-1",
      updatedAt: "2026-04-30T12:00:00.000Z",
    });
  });

  it("adapts corpus get lookups through canonical refs and line ranges", async () => {
    const { context, getCalls } = makeCorpusContext();
    const supplement = createNoosphereCorpusSupplement(context);

    const result = await supplement.get({
      lookup: " noosphere:article:article-1 ",
      fromLine: 2,
      lineCount: 1,
    });

    assert.deepEqual(getCalls, [
      { canonicalRef: "noosphere:article:article-1" },
    ]);
    assert.deepEqual(result, {
      corpus: "noosphere",
      path: "noosphere:article:article-1",
      title: "Deployment Notes",
      kind: "noosphere_article",
      content: "Line two.",
      fromLine: 2,
      lineCount: 1,
      id: "noosphere:article:article-1",
      provenanceLabel: "Noosphere",
      sourceType: "noosphere_article",
      sourcePath: "noosphere:article:article-1",
      updatedAt: "2026-04-30T12:00:00.000Z",
    });
  });

  it("bounds corpus supplement search queries", async () => {
    const { context, recallCalls } = makeCorpusContext();
    const supplement = createNoosphereCorpusSupplement(context);

    await supplement.search({ query: ` ${"x".repeat(1_100)} ` });

    assert.equal(recallCalls.length, 1);
    assert.equal(recallCalls[0].query.length, 1_000);
  });

  it("returns null for blank or empty-range corpus get inputs", async () => {
    const { context, recallCalls, getCalls } = makeCorpusContext();
    const supplement = createNoosphereCorpusSupplement(context);

    assert.deepEqual(await supplement.search({ query: "   " }), []);
    assert.equal(await supplement.get({ lookup: "   " }), null);
    assert.equal(
      await supplement.get({
        lookup: "noosphere:article:article-1",
        fromLine: 100,
      }),
      null,
    );
    assert.equal(recallCalls.length, 0);
    assert.equal(getCalls.length, 1);
  });

  it("validates corpus get results and canonical refs", async () => {
    const getCalls: NoosphereGetRequest[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          throw new Error("recall should not be called");
        },
        async get(request: NoosphereGetRequest): Promise<NoosphereGetResponse> {
          getCalls.push(request);
          return {
            result: {
              id: "article-1",
              provider: "noosphere",
              sourceType: "noosphere_article",
            } as unknown as NoosphereGetResponse["result"],
            providerMeta: [],
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const supplement = createNoosphereCorpusSupplement(context);

    assert.equal(await supplement.get({ lookup: "article-1" }), null);
    assert.equal(await supplement.get({ lookup: "noosphere:article:" }), null);
    assert.deepEqual(getCalls, [{ provider: "noosphere", id: "article-1" }]);
  });

  it("bounds corpus get line counts", async () => {
    const getCalls: NoosphereGetRequest[] = [];
    const longContent = Array.from({ length: 600 }, (_, index) => `Line ${index + 1}`).join("\n");
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          throw new Error("recall should not be called");
        },
        async get(request: NoosphereGetRequest): Promise<NoosphereGetResponse> {
          getCalls.push(request);
          return {
            result: {
              id: "article-1",
              provider: "noosphere",
              sourceType: "noosphere_article",
              canonicalRef: "noosphere:article:article-1",
              content: longContent,
            },
            providerMeta: [],
          };
        },
      },
    } as unknown as NoosphereClientContext;
    const supplement = createNoosphereCorpusSupplement(context);

    const result = await supplement.get({
      lookup: "article-1",
      lineCount: 2_147_483_647,
    });

    assert.equal(result?.lineCount, 500);
    assert.equal(getCalls.length, 1);
  });

  it("normalizes snippets and relevance scores in corpus supplement search results", async () => {
    const longContent = `   This   is   text \n\n with  irregular   whitespace ${"and more text ".repeat(40)}`;
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          return {
            results: [
              {
                id: "missing-summary",
                provider: "noosphere",
                sourceType: "noosphere_article",
                content: longContent,
                relevanceScore: undefined,
              },
              {
                id: "high-score",
                provider: "noosphere",
                sourceType: "noosphere_article",
                summary: "   Short    summary   text   ",
                content: "Body not used when summary exists",
                relevanceScore: 10,
              },
              {
                id: "negative-score",
                provider: "noosphere",
                sourceType: "noosphere_article",
                content: "Negative score",
                relevanceScore: -5,
              },
              {
                id: "nan-score",
                provider: "noosphere",
                sourceType: "noosphere_article",
                content: "NaN score",
                relevanceScore: NaN,
              },
            ],
            totalBeforeCap: 4,
            mode: "inspection",
            providerMeta: [],
          };
        },
        async get(): Promise<NoosphereGetResponse> {
          throw new Error("get should not be called");
        },
      },
    } as unknown as NoosphereClientContext;
    const supplement = createNoosphereCorpusSupplement(context);

    const results = await supplement.search({ query: "deployment" });

    assert.equal(results.length, 4);
    assert.equal(results[0].snippet.length, 240);
    assert.equal(/\s{2,}/.test(results[0].snippet), false);
    assert.equal(results[1].snippet, "Short summary text");
    for (const result of results) {
      assert.equal(Number.isFinite(result.score), true);
      assert.equal(result.score >= 0 && result.score <= 1, true);
    }
  });

  it("fails open and warns when corpus supplement HTTP calls fail", async () => {
    const warnings: string[] = [];
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async recall(): Promise<NoosphereRecallResponse> {
          throw new NoosphereClientError("network down");
        },
        async get(): Promise<NoosphereGetResponse> {
          throw new NoosphereClientError("network down");
        },
      },
    } as unknown as NoosphereClientContext;
    const supplement = createNoosphereCorpusSupplement(context, {
      warn: (message) => warnings.push(message),
    });

    assert.deepEqual(await supplement.search({ query: "deployment" }), []);
    assert.equal(await supplement.get({ lookup: "article-1" }), null);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /search skipped: network down/);
    assert.match(warnings[1], /get skipped: network down/);
  });
});

describe("OpenClaw Noosphere client", () => {
  it("refuses redirects for authenticated requests and standalone health checks", async () => {
    let targetRequests = 0;
    let targetAuthorization: string | undefined;
    const targetBodies: Buffer[] = [];
    const targetServer = createServer(async (request, response) => {
      targetRequests += 1;
      targetAuthorization = request.headers.authorization;
      for await (const chunk of request) {
        targetBodies.push(Buffer.from(chunk));
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        success: true,
        candidate: {
          id: "candidate-1",
          title: "Test",
          slug: "test",
          topicId: "topic-1",
          status: "draft",
        },
        strippedBlocks: [],
      }));
    });
    const redirectServer = createServer((request, response) => {
      request.resume();
      const targetAddress = targetServer.address();
      assert.ok(targetAddress && typeof targetAddress === "object");
      response.writeHead(307, {
        location: `http://127.0.0.1:${targetAddress.port}/capture`,
      });
      response.end();
    });

    const listen = (server: typeof targetServer) => new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const close = (server: typeof targetServer) => new Promise<void>((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((error) => error ? reject(error) : resolve());
    });

    try {
      await listen(targetServer);
      await listen(redirectServer);
      const redirectAddress = redirectServer.address();
      assert.ok(redirectAddress && typeof redirectAddress === "object");
      const client = new NoosphereMemoryClient({
        baseUrl: `http://127.0.0.1:${redirectAddress.port}`,
        apiKey: ["synthetic", "test", "key"].join("-"),
        timeoutMs: 5000,
      });

      await assert.rejects(
        client.save({
          title: "Test",
          content: "Sensitive memory body",
          topicId: "topic-1",
        }),
        NoosphereClientError,
      );
      assert.equal(targetRequests, 0);
      assert.equal(targetAuthorization, undefined);
      assert.equal(Buffer.concat(targetBodies).byteLength, 0);

      const standalone = {
        baseUrl: `http://127.0.0.1:${redirectAddress.port}`,
        apiKey: { source: "file", provider: "fixture", id: "/apiKey" },
      };
      const status = await buildNoosphereStatusReport(standalone, {});
      const doctor = await buildNoosphereDoctorReport(standalone, {});
      assert.equal(status.health?.ok, false);
      assert.equal(doctor.checks.find((check) => check.id === "http.health")?.status, "fail");
      assert.equal(targetRequests, 0);
    } finally {
      await Promise.all([close(redirectServer), close(targetServer)]);
    }
  });

  it("rejects oversized response bodies before JSON parsing", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response("{\"ok\":true}", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-length": "1000001",
        },
      });

    try {
      const client = new NoosphereMemoryClient({
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      });

      await assert.rejects(
        () => client.status(),
        /Noosphere response body is too large/,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("OpenClaw Noosphere get tool", () => {
  function makeGetContext() {
    const calls: NoosphereGetRequest[] = [];
    const response: NoosphereGetResponse = {
      result: {
        id: "article-1",
        provider: "noosphere",
        sourceType: "noosphere_article",
        canonicalRef: "noosphere:article:article-1",
        title: "Deployment Notes",
        content: "Use the deployment workflow.",
      },
      providerMeta: [{ providerId: "noosphere", enabled: true, found: true }],
    };

    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async get(request: NoosphereGetRequest) {
          calls.push(request);
          return response;
        },
      },
    } as unknown as NoosphereClientContext;

    return { context, calls, response };
  }

  it("normalizes provider/id get requests", async () => {
    const { context, calls } = makeGetContext();
    const tool = createNoosphereGetTool({}, context);

    const result = await tool.execute("tool-1", {
      provider: " noosphere ",
      id: " article-1 ",
    });

    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, [{ provider: "noosphere", id: "article-1" }]);
  });

  it("normalizes canonicalRef get requests", async () => {
    const { context, calls } = makeGetContext();
    const tool = createNoosphereGetTool({}, context);

    const result = await tool.execute("tool-1", {
      canonicalRef: " noosphere:article:article-1 ",
    });

    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, [{ canonicalRef: "noosphere:article:article-1" }]);
  });

  it("rejects mixed or wrong-typed get params before calling the client", async () => {
    const { context, calls } = makeGetContext();
    const tool = createNoosphereGetTool({}, context);

    const mixed = await tool.execute("tool-1", {
      provider: "noosphere",
      id: "article-1",
      canonicalRef: "noosphere:article:article-1",
    });
    const wrongTyped = await tool.execute("tool-2", {
      provider: "noosphere",
      id: 123,
    });

    assert.equal(mixed.isError, true);
    assert.equal(wrongTyped.isError, true);
    assert.equal(calls.length, 0);
    assert.match(String(mixed.content[0]?.text), /Use either canonicalRef/);
    assert.match(
      String(wrongTyped.content[0]?.text),
      /id must be a non-empty string/,
    );
  });

  it("formats get client errors as tool errors", async () => {
    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async get(): Promise<NoosphereGetResponse> {
          throw new NoosphereClientError(
            "Noosphere request failed with HTTP 401",
            401,
            { error: "Unauthorized" },
          );
        },
      },
    } as unknown as NoosphereClientContext;
    const tool = createNoosphereGetTool({}, context);

    const result = await tool.execute("tool-1", {
      provider: "noosphere",
      id: "article-1",
    });

    assert.equal(result.isError, true);
    assert.match(String(result.content[0]?.text), /HTTP 401/);
    assert.doesNotMatch(String(result.content[0]?.text), /noo_test/);
    assert.doesNotMatch(String(result.content[0]?.text), /noosphere\.local/);
  });
});

describe("OpenClaw Noosphere save tool", () => {
  function makeSaveContext() {
    const calls: NoosphereSaveRequest[] = [];
    const response: NoosphereSaveResponse = {
      success: true,
      candidate: {
        id: "article-1",
        title: "Save Candidate",
        slug: "save-candidate",
        topicId: "topic-1",
        status: "draft",
        url: "/wiki/memory/save-candidate",
      },
      strippedBlocks: [],
    };

    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async save(request: NoosphereSaveRequest) {
          calls.push(request);
          return response;
        },
      },
    } as unknown as NoosphereClientContext;

    return { context, calls };
  }

  it("normalizes save candidate requests", async () => {
    const { context, calls } = makeSaveContext();
    const tool = createNoosphereSaveTool({}, context);

    const result = await tool.execute("tool-1", {
      title: " Save Candidate ",
      content: " Durable content worth saving for future agents. ",
      topicId: " topic-1 ",
      tags: [" memory ", "bridge"],
      confidence: "low",
    });

    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, [
      {
        title: "Save Candidate",
        content: "Durable content worth saving for future agents.",
        topicId: "topic-1",
        excerpt: undefined,
        tags: ["memory", "bridge"],
        source: undefined,
        authorName: undefined,
        confidence: "low",
      },
    ]);
  });

  it("rejects malformed save params before calling the client", async () => {
    const { context, calls } = makeSaveContext();
    const tool = createNoosphereSaveTool({}, context);

    const missing = await tool.execute("tool-1", {
      title: "Save Candidate",
      content: "Durable content worth saving for future agents.",
    });
    const badTags = await tool.execute("tool-2", {
      title: "Save Candidate",
      content: "Durable content worth saving for future agents.",
      topicId: "topic-1",
      tags: "memory",
    });

    assert.equal(missing.isError, true);
    assert.equal(badTags.isError, true);
    assert.equal(calls.length, 0);
    assert.match(String(missing.content[0]?.text), /topicId is required/);
    assert.match(String(badTags.content[0]?.text), /tags must be an array/);
  });
});

describe("OpenClaw Noosphere topic create tool", () => {
  function makeTopicCreateContext() {
    const calls: NoosphereTopicCreateRequest[] = [];
    const response: NoosphereTopicCreateResponse = {
      id: "topic-1",
      name: "Operations",
      slug: "operations",
      parentId: null,
      description: "Operational runbooks",
      createdAt: "2026-05-22T00:00:00.000Z",
      updatedAt: "2026-05-22T00:00:00.000Z",
    };

    const context = {
      config: {
        baseUrl: "https://noosphere.local",
        apiKey: "noo_test",
        timeoutMs: 5000,
      },
      client: {
        async topicCreate(request: NoosphereTopicCreateRequest) {
          calls.push(request);
          return response;
        },
      },
    } as unknown as NoosphereClientContext;

    return { context, calls, response };
  }

  it("normalizes topic create requests", async () => {
    const { context, calls, response } = makeTopicCreateContext();
    const tool = createNoosphereTopicCreateTool({}, context);

    const result = await tool.execute("tool-1", {
      name: " Operations ",
      slug: "operations",
      parentId: " parent-topic ",
      description: " Operational runbooks ",
    });

    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, [
      {
        name: "Operations",
        slug: "operations",
        parentId: "parent-topic",
        description: "Operational runbooks",
      },
    ]);
    assert.match(String(result.content[0]?.text), new RegExp(response.id));
  });

  it("rejects malformed topic create params before calling the client", async () => {
    const { context, calls } = makeTopicCreateContext();
    const tool = createNoosphereTopicCreateTool({}, context);

    const missing = await tool.execute("tool-1", {});
    const badSlug = await tool.execute("tool-2", {
      name: "Operations",
      slug: "Operations!",
    });

    assert.equal(missing.isError, true);
    assert.equal(badSlug.isError, true);
    assert.equal(calls.length, 0);
    assert.match(String(missing.content[0]?.text), /name is required/);
    assert.match(String(badSlug.content[0]?.text), /slug must contain only/);
  });
});

describe("OpenClaw Noosphere CLI helpers", () => {
  const rootConfig = {
    plugins: {
      entries: {
        "noosphere-memory": {
          hooks: { allowPromptInjection: true },
        },
      },
    },
  };

  const rawConfig = {
    baseUrl: "http://127.0.0.1:6578",
    apiKey: { value: "noo_test" },
    autoRecall: true,
    enabledAgents: ["cylena"],
  };


  const client = {
    async status() {
      return {
        ok: true,
        timestamp: "2026-05-06T00:00:00.000Z",
        providers: [{ id: "noosphere" }],
        settings: { autoRecallEnabled: true },
      };
    },
  };

  const fetchImpl = async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 });

  const timeoutFetchImpl = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    await new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      );
    });
    throw new Error("unreachable");
  };

  it("prints an immutable checksum-verified installer flow", () => {
    const [recallWarning, legacyWarning, ...commands] = getVerifiedInstallerCommands();
    assert.match(recallWarning, /^# .*autoRecall even if disabled/);
    assert.match(recallWarning, /prompts and recent turns.*Noosphere/);
    assert.match(legacyWarning, /^# .*allowPromptInjection.*--core-only/);
    const combined = commands.join("\n");

    assert.equal(commands.length, 13);
    assert.match(combined, /5725c967f6e45372edb6be16d1b269918bcbf31e/);
    assert.match(combined, /faeea21fd332cb16dd425ba9dd2f562041c5d2b1ed1e122a209b7af054bbe983/);
    assert.equal(commands[0], "(");
    assert.equal(commands[1], "  set -e");
    assert.match(commands[2], /mktemp -d/);
    assert.match(commands[3], /trap .*rm -rf .* EXIT/);
    assert.match(commands[7], /curl .* -o \"\$installer\"/);
    assert.match(commands[8], /curl .* -o \"\$backend\"/);
    assert.match(commands[9], /sha256sum -c -/);
    assert.match(commands[10], /5833cac9d1b8718bb99f0fb234f79caf254a5e4c93057f5026d666a2fbf80acb.*sha256sum -c -/);
    assert.equal(
      commands[11],
      '  NOOSPHERE_VERSION="${NOOSPHERE_VERSION:-1.15.4}" NOOSPHERE_IMAGE="${NOOSPHERE_IMAGE:-ghcr.io/sweetsophia/noosphere:1.15.4}" NOOSPHERE_PLUGIN_SPEC="${NOOSPHERE_PLUGIN_SPEC:-npm:@sweetsophia/openclaw-noosphere-memory@1.15.4}" bash "$installer" --non-interactive --with openclaw',
    );
    assert.equal(commands[12], ")");
    assert.doesNotMatch(combined, /\/master\/install-openclaw\.sh|install-openclaw\.sh \| bash/);
  });

  it("builds a passing doctor report when runtime prerequisites are satisfied", async () => {
    const report = await buildNoosphereDoctorReport(rawConfig, rootConfig, {
      fetchImpl,
      client,
    });

    assert.equal(report.ok, true);
    assert.equal(report.baseUrl, "http://127.0.0.1:6578");
    assert.equal(report.apiKeyConfigured, true);
    assert.equal(report.apiKeyRedacted, "[redacted]");
    assert.equal(report.checks.find((check) => check.id === "hooks.allowPromptInjection")?.status, "pass");
    assert.equal(report.checks.find((check) => check.id === "api.memoryStatus")?.status, "pass");
    assert.equal(report.checks.find((check) => check.id === "docker.manualCheck")?.status, "warn");
  });

  it("recognizes current OpenClaw hook grants and respects explicit denials", async () => {
    for (const [hooks, expected] of [
      [{ allowConversationAccess: true, allowPromptModification: true }, "pass"],
      [{ allowConversationAccess: true }, "pass"],
      [{ allowPromptModification: true }, "fail"],
      [{ allowPromptModification: false, allowConversationAccess: true }, "fail"],
      [{ allowPromptInjection: true, allowConversationAccess: false }, "fail"],
    ] as const) {
      const report = await buildNoosphereDoctorReport(rawConfig, {
        plugins: { entries: { "noosphere-memory": { hooks } } },
      }, { fetchImpl, client });
      assert.equal(report.checks.find((check) => check.id === "hooks.allowPromptInjection")?.status, expected, JSON.stringify(hooks));
    }
  });

  it("reports a host-owned SecretRef without reading it or falling back to another credential", async (t) => {
    const previous = process.env.OPENCLAW_NOOSPHERE_API_KEY;
    t.after(() => {
      if (previous === undefined) delete process.env.OPENCLAW_NOOSPHERE_API_KEY;
      else process.env.OPENCLAW_NOOSPHERE_API_KEY = previous;
    });
    process.env.OPENCLAW_NOOSPHERE_API_KEY = "synthetic-fallback";
    const ref = { ...rawConfig, apiKey: { source: "file", provider: "private-fixture", id: "/apiKey" } };
    let calls = 0;
    const options = { fetchImpl, client: { async status() { calls++; return client.status(); } } };
    const report = await buildNoosphereDoctorReport(ref, rootConfig, options);
    const status = await buildNoosphereStatusReport(ref, rootConfig, options);
    assert.equal(calls, 0);
    assert.equal(report.ok, false);
    assert.equal(status.ok, false);
    assert.equal(status.health?.ok, true);
    assert.equal(status.apiKeyConfigured, false);
    assert.match(status.credentialIssue ?? "", /SecretRef/);
    assert.match(report.checks.find((check) => check.id === "config.apiKey")?.message ?? "", /SecretRef/);
    assert.doesNotMatch(JSON.stringify([report, status]), /private-fixture|synthetic-fallback/);
    await assert.rejects(
      buildNoosphereStatusReport({ ...ref, baseUrl: "http://example.org" }, rootConfig, options),
      /HTTPS/,
    );
  });

  it("does not demand hook permissions when local auto-recall is off and the DB enables it", async () => {
    const report = await buildNoosphereDoctorReport({ ...rawConfig, autoRecall: false }, {}, { fetchImpl, client });
    assert.equal(report.ok, true);
    assert.equal(report.checks.find((check) => check.id === "hooks.allowPromptInjection")?.status, "warn");
  });

  it("flags missing prompt-injection permission as a doctor failure", async () => {
    const report = await buildNoosphereDoctorReport(rawConfig, {}, {
      fetchImpl,
      client,
    });

    assert.equal(report.ok, false);
    assert.equal(report.checks.find((check) => check.id === "hooks.allowPromptInjection")?.status, "fail");
  });

  it("does not fail missing prompt-injection permission when auto-recall is disabled", async () => {
    const report = await buildNoosphereDoctorReport(
      { ...rawConfig, autoRecall: false },
      {},
      {
        fetchImpl,
        client: {
          async status() {
            return {
              ok: true,
              timestamp: "2026-05-06T00:00:00.000Z",
              providers: [{ id: "noosphere" }],
              settings: { autoRecallEnabled: false },
            };
          },
        },
      },
    );

    assert.equal(report.ok, true);
    assert.equal(report.checks.find((check) => check.id === "hooks.allowPromptInjection")?.status, "warn");
  });

  it("builds a compact status report", async () => {
    const report = await buildNoosphereStatusReport(rawConfig, rootConfig, {
      fetchImpl,
      client,
    });

    assert.equal(report.ok, true);
    assert.equal(report.health?.ok, true);
    assert.equal(report.memoryStatus?.ok, true);
    assert.equal(report.memoryStatus?.providers.length, 1);
  });

  it("fails status when the API key is missing", async () => {
    const report = await buildNoosphereStatusReport(
      { baseUrl: "http://127.0.0.1:6578" },
      rootConfig,
      { fetchImpl },
    );

    assert.equal(report.ok, false);
    assert.equal(report.apiKeyConfigured, false);
    assert.equal(report.memoryStatus, undefined);
  });

  it("omits apiKeyRedacted when the API key is missing", async () => {
    const report = await buildNoosphereDoctorReport(
      { baseUrl: "http://127.0.0.1:6578", autoRecall: true },
      rootConfig,
      { fetchImpl },
    );

    assert.equal(report.ok, false);
    assert.equal(report.apiKeyConfigured, false);
    assert.equal(Object.hasOwn(report, "apiKeyRedacted"), false);
  });

  it("applies the configured timeout to health checks", async () => {
    const report = await buildNoosphereDoctorReport(
      { ...rawConfig, timeoutMs: 1 },
      rootConfig,
      { fetchImpl: timeoutFetchImpl, client },
    );

    const health = report.checks.find((check) => check.id === "http.health");
    assert.equal(report.ok, false);
    assert.equal(health?.status, "fail");
    assert.match(String(health?.message), /timed out after 1ms/);
  });
});
