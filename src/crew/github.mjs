import { run } from './proc.mjs';

export function normalizeIssue(issue) {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body || '',
    url: issue.html_url || issue.url,
  };
}

// gh's sign-in token expires after 8 hours, in the middle of a night, and gh renews it when it is asked.
const TOKEN_AGE_MS = 10 * 60_000;
// Stopping gh while it renews the token can lose the sign-in, so it gets a long time.
const GH_TIMEOUT_MS = 180_000;

export function createGitHub(config, { fetchImpl = fetch, retryDelayMs = 1000 } = {}) {
  let asked = null;
  let askedAt = 0;

  async function askGh() {
    const result = await run('gh', ['auth', 'token'], { timeoutMs: GH_TIMEOUT_MS });
    const token = result.stdout.trim();
    if (result.code === 0 && token) return token;
    asked = null;
    throw new Error('Failed to get GitHub token via "gh auth token"');
  }

  /** One call to gh at a time: requests that arrive together share its answer. */
  function getToken() {
    if (config.githubToken) return config.githubToken;
    if (!asked || Date.now() - askedAt > TOKEN_AGE_MS) {
      askedAt = Date.now();
      asked = askGh();
    }
    return asked;
  }

  async function request(path, options = {}) {
    const activeToken = await getToken();
    const url = path.startsWith('http') ? path : `https://api.github.com/repos/${config.zooRepo}${path}`;
    const method = options.method || 'GET';
    const headers = {
      Authorization: `token ${activeToken}`,
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'Murphy-Spec-Agent',
      ...options.headers,
    };

    let tries = 0;
    let renewed = false;
    while (tries <= 2) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), config.apiTimeoutMs || 60000);
      try {
        const response = await fetchImpl(url, {
          ...options,
          method,
          headers,
          signal: controller.signal,
        });

        let data = {};
        try {
          data = await response.json();
        } catch {
          // Not JSON
        }

        if (response.ok) return { ok: true, status: response.status, data };

        // The token can expire while it is kept. Ask gh for a new one, once per request.
        if (response.status === 401 && !renewed && !config.githubToken) {
          renewed = true;
          asked = null;
          headers.Authorization = `token ${await getToken()}`;
          continue;
        }

        const errorMsg = data.message || 'Unknown error';
        const error = new Error(`GitHub API error ${response.status}: ${errorMsg}`);
        error.status = response.status;

        if (method === 'GET' && (response.status === 429 || response.status >= 500)) {
          if (tries < 2) {
            tries++;
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
            continue;
          }
        }
        return { ok: false, status: response.status, error };
      } catch (err) {
        if (method === 'GET' && tries < 2) {
          tries++;
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
          continue;
        }
        return { ok: false, error: err };
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  return {
    request,
    async listOpenBugs() {
      let allIssues = [];
      let page = 1;
      while (true) {
        const res = await request(`/issues?labels=bug&state=open&sort=created&direction=asc&per_page=100&page=${page}`);
        if (!res.ok) throw res.error;
        allIssues = allIssues.concat(res.data);
        if (res.data.length < 100) break;
        page++;
      }
      return allIssues
        .filter((i) => !i.pull_request)
        .map(normalizeIssue);
    },

    async commentOnce(issue, marker, text) {
      const issueNumber = typeof issue === 'object' ? issue.number : issue;
      
      for (let round = 0; round < 3; round++) {
        if (round > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        
        let comments = [];
        let page = 1;
        let listFailed = false;
        while (true) {
          const res = await request(`/issues/${issueNumber}/comments?per_page=100&page=${page}`);
          if (!res.ok) {
            listFailed = true;
            break;
          }
          comments = comments.concat(res.data);
          if (res.data.length < 100) break;
          page++;
        }

        if (listFailed) continue;

        const existing = comments.find((c) => c.body && c.body.includes(marker));
        if (existing) {
          return { url: existing.html_url || existing.url, created: false };
        }

        const postRes = await request(`/issues/${issueNumber}/comments`, {
          method: 'POST',
          body: JSON.stringify({ body: `${marker}\n${text}` }),
        });

        if (postRes.ok) {
          return { url: postRes.data.html_url || postRes.data.url, created: true };
        }
      }
      throw new Error(`Failed to post comment after 3 rounds`);
    },
  };
}
