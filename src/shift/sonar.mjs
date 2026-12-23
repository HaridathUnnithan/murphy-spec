
export function createSonar(config, { fetchImpl = fetch, sleep }) {
  const { sonarProject, sonarToken } = config;
  const baseUrl = 'https://sonarcloud.io';

  async function get(path, query) {
    const url = new URL(`${baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.append(key, value);
      }
    }

    const headers = {};
    if (sonarToken) {
      headers['Authorization'] = `Bearer ${sonarToken}`;
    }

    for (let i = 0; i < 3; i++) {
      try {
        const response = await fetchImpl(url.toString(), {
          headers,
          signal: AbortSignal.timeout(60_000),
        });

        if (response.ok) {
          return await response.json();
        }

        if (i === 2) {
          throw new Error(`Request failed with status ${response.status}`);
        }
      } catch (err) {
        if (i === 2) throw err;
      }
      await sleep(1000);
    }
  }

  return {
    async gate(pullNumber) {
      const data = await get('/api/project_pull_requests/list', { project: sonarProject });
      const entry = data.pullRequests?.find((pr) => String(pr.key) === String(pullNumber));
      if (!entry) return undefined;
      return { status: entry.status?.qualityGateStatus, sha: entry.commit?.sha };
    },

    async violations(pullNumber) {
      const issuesData = await get('/api/issues/search', {
        componentKeys: sonarProject,
        pullRequest: String(pullNumber),
        resolved: 'false',
        ps: '100',
      });

      const hotspotsData = await get('/api/hotspots/search', {
        projectKey: sonarProject,
        pullRequest: String(pullNumber),
        status: 'TO_REVIEW',
        ps: '100',
      });

      const results = [];
      for (const issue of (issuesData.issues || [])) {
        results.push({
          rule: issue.rule,
          component: issue.component,
          line: issue.line || 1,
          message: issue.message,
        });
      }

      for (const hotspot of (hotspotsData.hotspots || [])) {
        results.push({
          rule: hotspot.ruleKey || `security-hotspot:${hotspot.securityCategory}`,
          component: hotspot.component,
          line: hotspot.line || 1,
          message: hotspot.message,
        });
      }

      if (results.length === 0) {
        const gateData = await get('/api/qualitygates/project_status', {
          projectKey: sonarProject,
          pullRequest: String(pullNumber),
        });

        const conditions = gateData.projectStatus?.conditions || [];
        for (const cond of conditions) {
          if (cond.status === 'ERROR') {
            results.push({
              rule: 'quality-gate',
              component: '',
              line: 1,
              message: `Quality Gate condition ${cond.metricKey} is ${cond.actualValue}, the limit is ${cond.errorThreshold}`,
            });
          }
        }

        if (results.length === 0) {
          results.push({
            rule: 'quality-gate',
            component: '',
            line: 1,
            message: 'The Quality Gate failed without naming a rule',
          });
        }
      }

      return results.slice(0, 10);
    },

    link(pullNumber) {
      return `${baseUrl}/summary/new_code?id=${sonarProject}&pullRequest=${pullNumber}`;
    },
  };
}
