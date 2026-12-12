import type { CredentialValidators, ProviderExecutors } from "../../core/types.ts";
import type { OAuthProviderContext, ProviderActionHandlers } from "../provider-executors.ts";

import { optionalStringOrNull, requiredString } from "../../core/cast.ts";
import { defineOAuthProviderExecutors } from "../provider-executors.ts";
import { providerInputError, providerResponseError } from "../provider-runtime.ts";
import { googleJsonRequest, googleRequest } from "./runtime-request.ts";

const service = "google_workspace_admin";
const directoryApiBaseUrl = "https://admin.googleapis.com/admin/directory/v1";
const googleUserInfoUrl = "https://www.googleapis.com/oauth2/v3/userinfo";

type GoogleWorkspaceAdminActionHandler = (
  input: Record<string, unknown>,
  context: OAuthProviderContext,
) => Promise<unknown>;

interface AliasPayload {
  id?: string;
  etag?: string;
  primaryEmail?: string;
  alias?: string;
}

interface AliasCollectionPayload {
  aliases?: AliasPayload[];
}

interface NormalizedAlias {
  id: string;
  primaryEmail: string | null;
  alias: string;
  etag: string | null;
}

interface DirectoryRequestInput {
  context: OAuthProviderContext;
  method?: string;
  body?: unknown;
}

export const googleWorkspaceAdminActionHandlers: ProviderActionHandlers<
  "google_workspace_admin",
  GoogleWorkspaceAdminActionHandler
> = {
  list_user_aliases: listUserAliases,
  create_user_alias: createUserAlias,
  delete_user_alias: deleteUserAlias,
};

export const executors: ProviderExecutors = defineOAuthProviderExecutors(service, googleWorkspaceAdminActionHandlers);

export const credentialValidators: CredentialValidators = {
  async oauth2(input, { fetcher, signal }) {
    const context: OAuthProviderContext = { accessToken: input.accessToken, fetcher, signal };
    const profile = await googleJsonRequest<{
      email?: string;
      name?: string;
      sub?: string;
    }>(googleUserInfoUrl, context);
    // A live Google token is not enough: the account must also be allowed to call the Admin SDK for its domain.
    // Reading the account's own aliases is the cheapest Directory call covered by the requested scopes.
    if (profile.email) {
      await directoryJsonRequest<AliasCollectionPayload>(userAliasesPath(profile.email), { context });
    }
    return {
      profile: {
        accountId: profile.email ?? profile.sub ?? "google_workspace_admin:oauth2",
        displayName: profile.name ?? profile.email ?? "Google Workspace Admin",
      },
      metadata: {
        currentAccount: profile,
      },
    };
  },
};

async function listUserAliases(input: Record<string, unknown>, context: OAuthProviderContext) {
  const userKey = requiredString(input.userKey, "userKey", providerInputError);
  const payload = await directoryJsonRequest<AliasCollectionPayload>(userAliasesPath(userKey), { context });
  return { aliases: (payload.aliases ?? []).map(normalizeAlias) };
}

async function createUserAlias(input: Record<string, unknown>, context: OAuthProviderContext) {
  const userKey = requiredString(input.userKey, "userKey", providerInputError);
  const alias = requiredString(input.alias, "alias", providerInputError);
  const payload = await directoryJsonRequest<AliasPayload>(userAliasesPath(userKey), {
    context,
    method: "POST",
    body: { alias },
  });
  return { alias: normalizeAlias(payload) };
}

async function deleteUserAlias(input: Record<string, unknown>, context: OAuthProviderContext) {
  const userKey = requiredString(input.userKey, "userKey", providerInputError);
  const alias = requiredString(input.alias, "alias", providerInputError);
  await directoryRequest(`${userAliasesPath(userKey)}/${encodeURIComponent(alias)}`, { context, method: "DELETE" });
  return { deleted: true, alias };
}

function userAliasesPath(userKey: string): string {
  return `/users/${encodeURIComponent(userKey)}/aliases`;
}

function normalizeAlias(payload: AliasPayload): NormalizedAlias {
  return {
    id: requiredString(payload.id, "Google Workspace alias response field id", providerResponseError),
    // The live users.aliases.insert response omits primaryEmail even though the API reference lists it.
    primaryEmail: optionalStringOrNull(payload.primaryEmail),
    alias: requiredString(payload.alias, "Google Workspace alias response field alias", providerResponseError),
    etag: optionalStringOrNull(payload.etag),
  };
}

function directoryRequest(path: string, input: DirectoryRequestInput): Promise<Response> {
  return googleRequest(`${directoryApiBaseUrl}${path}`, {
    accessToken: input.context.accessToken,
    fetcher: input.context.fetcher,
    signal: input.context.signal,
    method: input.method,
    body: input.body,
  });
}

async function directoryJsonRequest<T>(path: string, input: DirectoryRequestInput): Promise<T> {
  const response = await directoryRequest(path, input);
  return (await response.json()) as T;
}
