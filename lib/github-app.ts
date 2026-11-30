import { createPrivateKey, createSign } from "node:crypto";
import { z } from "zod";

const apiBaseUrl = "https://api.github.com";
const githubApiVersion = "2022-11-28";
const maxAttempts = 3;
const maxRetryDelayMs = 15_000;

const installationTokenSchema = z.object({
  token: z.string().min(1),
  expires_at: z.iso.datetime({ offset: true }),
});

export class GitHubApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number | null = null,
    readonly retryAt: string | null = null,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

export type GitHubAppCredentials = {
  appId: string;
  installationId: string;
  privateKey: string;
};

export type GitHubAppEnvironment = {
  GITHUB_APP_ID?: string;
  GITHUB_APP_INSTALLATION_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
};

function getDefaultGitHubAppEnvironment(): GitHubAppEnvironment {
  return {
    GITHUB_APP_ID: process.env.GITHUB_APP_ID,
    GITHUB_APP_INSTALLATION_ID: process.env.GITHUB_APP_INSTALLATION_ID,
    GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY,
  };
}

export type GitHubRateLimit = {
  remaining: number | null;
  resetAt: string | null;
};

export type GitHubAppClient = {
  getJson(path: string): Promise<unknown>;
  getRateLimit(): GitHubRateLimit;
};

export function getGitHubAppCredentials(
  env: GitHubAppEnvironment = getDefaultGitHubAppEnvironment(),
): GitHubAppCredentials {
  const appId = env.GITHUB_APP_ID;
  const installationId = env.GITHUB_APP_INSTALLATION_ID;
  const privateKey = env.GITHUB_APP_PRIVATE_KEY;

  if (!appId || !/^[1-9]\d*$/.test(appId)) {
    throw new GitHubApiError("GitHub App ID is not configured.", "configuration_error");
  }
  if (!installationId || !/^[1-9]\d*$/.test(installationId)) {
    throw new GitHubApiError("GitHub App installation ID is not configured.", "configuration_error");
  }
  if (!privateKey?.includes("PRIVATE KEY")) {
    throw new GitHubApiError("GitHub App private key is not configured.", "configuration_error");
  }

  return { appId, installationId, privateKey };
}

export function createGitHubAppJwt(
  credentials: GitHubAppCredentials,
  now = Date.now(),
): string {
  const issuedAt = Math.floor(now / 1000) - 60;
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iat: issuedAt,
    exp: issuedAt + 9 * 60,
    iss: credentials.appId,
  })).toString("base64url");
  const signingInput = `${header}.${payload}`;

  try {
    const privateKey = createPrivateKey(credentials.privateKey.replace(/\\n/g, "\n"));
    const signer = createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    return `${signingInput}.${signer.sign(privateKey).toString("base64url")}`;
  } catch {
    throw new GitHubApiError("GitHub App private key could not be loaded.", "configuration_error");
  }
}

async function createInstallationToken(
  credentials: GitHubAppCredentials,
  fetcher: typeof fetch,
): Promise<string> {
  const appJwt = createGitHubAppJwt(credentials);
  let response: Response;
  try {
    response = await fetcher(
      `${apiBaseUrl}/app/installations/${credentials.installationId}/access_tokens`,
      {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${appJwt}`,
          "X-GitHub-Api-Version": githubApiVersion,
        },
        signal: AbortSignal.timeout(20_000),
      },
    );
  } catch {
    throw new GitHubApiError("Could not request a GitHub App installation token.", "network_error");
  }

  if (!response.ok) {
    throw new GitHubApiError(
      "GitHub rejected the App installation token request.",
      "installation_token_error",
      response.status,
    );
  }

  const tokenResult = installationTokenSchema.safeParse(await response.json());
  if (!tokenResult.success) {
    throw new GitHubApiError("GitHub returned an invalid installation token response.", "invalid_response");
  }
  return tokenResult.data.token;
}

function getRateLimitResetAt(response: Response): string | null {
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  return Number.isFinite(reset) && reset > 0
    ? new Date(reset * 1000).toISOString()
    : null;
}

function isRateLimited(response: Response, body: string): boolean {
  return response.status === 429
    || (response.status === 403 && (
      response.headers.get("x-ratelimit-remaining") === "0"
      || response.headers.has("retry-after")
      || /rate limit/i.test(body)
    ));
}

function getRetryDelay(response: Response, attempt: number, body: string): number | null {
  if (response.status >= 500) {
    return 250 * 2 ** attempt;
  }

  const retryAfter = Number(response.headers.get("retry-after"));
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
    ? retryAfter * 1000
    : Number.isFinite(reset) && reset > 0
      ? Math.max(0, reset * 1000 - Date.now())
      : null;

  if (!isRateLimited(response, body)) {
    return null;
  }
  return waitMs !== null && waitMs <= maxRetryDelayMs ? waitMs : null;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function createGitHubAppClient(
  env: GitHubAppEnvironment = getDefaultGitHubAppEnvironment(),
  fetcher: typeof fetch = fetch,
): Promise<GitHubAppClient> {
  const credentials = getGitHubAppCredentials(env);
  const token = await createInstallationToken(credentials, fetcher);
  let rateLimit: GitHubRateLimit = { remaining: null, resetAt: null };

  return {
    async getJson(path: string): Promise<unknown> {
      if (!path.startsWith("/") || path.startsWith("//")) {
        throw new GitHubApiError("GitHub API paths must be relative to api.github.com.", "invalid_path");
      }

      const url = new URL(path, apiBaseUrl);
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        let response: Response;
        try {
          response = await fetcher(url, {
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: `Bearer ${token}`,
              "X-GitHub-Api-Version": githubApiVersion,
            },
            signal: AbortSignal.timeout(20_000),
          });
        } catch {
          if (attempt < maxAttempts - 1) {
            await wait(250 * 2 ** attempt);
            continue;
          }
          throw new GitHubApiError("GitHub API request failed after retries.", "network_error");
        }

        const remainingHeader = response.headers.get("x-ratelimit-remaining");
        const remaining = Number(remainingHeader);
        rateLimit = {
          remaining: Number.isFinite(remaining) ? remaining : rateLimit.remaining,
          resetAt: getRateLimitResetAt(response) ?? rateLimit.resetAt,
        };

        if (response.ok) {
          try {
            return await response.json();
          } catch {
            throw new GitHubApiError("GitHub API returned invalid JSON.", "invalid_response", response.status);
          }
        }

        const body = await response.clone().text();
        const rateLimited = isRateLimited(response, body);
        const retryDelay = rateLimited
          ? getRetryDelay(response, attempt, body) ?? -1
          : response.status >= 500
            ? getRetryDelay(response, attempt, body) ?? -1
            : -1;

        if (retryDelay >= 0 && attempt < maxAttempts - 1) {
          await wait(retryDelay);
          continue;
        }

        throw new GitHubApiError(
          rateLimited
            ? "GitHub API rate limit reached."
            : `GitHub API returned HTTP ${response.status}.`,
          rateLimited ? "rate_limited" : "github_api_error",
          response.status,
          rateLimit.resetAt,
        );
      }

      throw new GitHubApiError("GitHub API request failed after retries.", "network_error");
    },
    getRateLimit: () => rateLimit,
  };
}
