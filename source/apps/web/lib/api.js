// One place for the API base URL, dev auth header, and the ok-check + JSON parse.
// Routes call apiFetch(path) for their slice; useApi wraps it with loading/error state.
export const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
export const authHeaders = process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN
  ? { Authorization: `Bearer ${process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN}` }
  : {};

export async function apiFetch(path, { signal, headers = {} } = {}) {
  const res = await fetch(`${apiUrl}${path}`, { headers: { ...authHeaders, ...headers }, signal });
  if (!res.ok) {
    const error = new Error(`Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

export async function apiPost(path, body, { headers = {} } = {}) {
  return apiWrite("POST", path, body, headers);
}

export async function apiPut(path, body, { headers = {} } = {}) {
  return apiWrite("PUT", path, body, headers);
}

async function apiWrite(method, path, body, headers = {}) {
  const res = await fetch(`${apiUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...authHeaders, ...headers },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}
