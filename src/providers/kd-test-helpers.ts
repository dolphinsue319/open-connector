import type { ResolvedCredential } from "../core/types.ts";

import { withProviderNetworkPolicy } from "../core/provider-network-policy.ts";

/**
 * Credential factories for the fork-local provider tests.
 *
 * Upstream deleted `provider-proxy-loader.test-helpers.ts` when it ported the
 * providers to the hosted runtime (aef8d772). The self-hosted providers kept in
 * this fork still test their executors directly, so the two factories they used
 * live here instead.
 */
export function apiKeyCredential(apiKey: string, values: Record<string, string> = {}): ResolvedCredential {
  return {
    authType: "api_key",
    apiKey,
    values: { apiKey, ...values },
    profile: { accountId: "acct_1", displayName: "Test", grantedScopes: [] },
    metadata: values,
  };
}

export function customCredential(values: Record<string, string>): ResolvedCredential {
  return {
    authType: "custom_credential",
    values,
    profile: { accountId: "acct_1", displayName: "Test", grantedScopes: [] },
    metadata: values,
  };
}

/**
 * Bind the deployment's private-network opt-in around every function in `map`.
 *
 * Upstream v1.11 replaced the process-global `setPrivateNetworkAccessAllowed()`
 * with a runtime-scoped policy (`withProviderNetworkPolicy`), which the server
 * binds from OOMOL_CONNECT_ALLOW_PRIVATE_NETWORK around each execution. The
 * self-hosted providers' tests mirror that binding here.
 */
export function withPrivateNetwork<T extends Record<string, unknown>>(map: T): T {
  const bound: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(map)) {
    bound[key] =
      typeof value === "function"
        ? (...args: unknown[]) =>
            withProviderNetworkPolicy({ allowPrivateNetwork: true }, () =>
              (value as (...a: unknown[]) => unknown)(...args),
            )
        : value;
  }
  return bound as T;
}
