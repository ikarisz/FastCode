'use strict';

/**
 * Authenticated loopback client for FastCode's native Rust Win32 API server.
 * Credentials are injected strictly via process env by fastcode.exe.
 */

function getConfig() {
  const baseUrl = process.env.FASTCODE_API_URL;
  const token = process.env.FASTCODE_API_TOKEN;
  if (!baseUrl || !token) {
    return null;
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ''), token };
}

async function requestJson(method, path, body) {
  const cfg = getConfig();
  if (!cfg) {
    throw new Error('FastCode Native Rust API is unavailable (FASTCODE_API_URL not set).');
  }

  const headers = {
    'X-FastCode-Token': cfg.token,
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const res = await fetch(`${cfg.baseUrl}${path}`, init);
  const text = await res.text();
  let parsed = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!res.ok) {
    throw new Error(parsed.error || `Rust API HTTP ${res.status}`);
  }
  return parsed;
}

module.exports = {
  isAvailable() {
    return getConfig() !== null;
  },
  async getMetrics() {
    return requestJson('GET', '/api/metrics');
  },
  async getPorts() {
    const data = await requestJson('GET', '/api/ports');
    return Array.isArray(data.ports) ? data.ports : [];
  },
  async killPort(pid) {
    return requestJson('POST', '/api/ports/kill', { pid: Number(pid) });
  },
  async getProjects(query = '') {
    const qs = query ? `?q=${encodeURIComponent(query)}` : '';
    const data = await requestJson('GET', `/api/projects${qs}`);
    return Array.isArray(data.projects) ? data.projects : [];
  },
  async openProject(folderPath) {
    return requestJson('POST', '/api/open', { path: folderPath });
  },
  async getGraph(rootDir) {
    return requestJson('GET', `/api/graph?root=${encodeURIComponent(rootDir)}`);
  },
};
