// Attaches the server-issued admin session token to this site's /api/ calls,
// and saves a new token whenever an admin login response returns one.
// The server trusts only this signed token, never the plain role/id headers.
export const ADMIN_TOKEN_KEY = 'hor_katha_admin_token';

export function clearAdminToken(): void {
  try {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function installAdminTokenFetch(): void {
  if (typeof window === 'undefined' || (window as any).__boscAdminFetch) return;
  (window as any).__boscAdminFetch = true;

  // Old builds kept the admin password in plain text; remove it.
  try {
    localStorage.removeItem('hor_katha_admin_password');
  } catch {
    // ignore
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let url = '';
    try {
      url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : (input as Request).url;
    } catch {
      url = '';
    }
    let isApi = false;
    try {
      const u = new URL(url, window.location.href);
      isApi = u.origin === window.location.origin && u.pathname.startsWith('/api/');
    } catch {
      isApi = false;
    }
    if (!isApi) return originalFetch(input as any, init);

    const token = (() => {
      try {
        return localStorage.getItem(ADMIN_TOKEN_KEY) || '';
      } catch {
        return '';
      }
    })();
    let nextInit = init;
    if (token) {
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      headers.set('x-bosc-admin-token', token);
      nextInit = { ...(init || {}), headers };
    }
    const res = await originalFetch(input as any, nextInit);

    const path = (() => {
      try {
        return new URL(url, window.location.href).pathname;
      } catch {
        return '';
      }
    })();
    if (path.startsWith('/api/admin/') && res.ok) {
      res
        .clone()
        .json()
        .then((data: any) => {
          if (data && typeof data.adminToken === 'string' && data.adminToken) {
            localStorage.setItem(ADMIN_TOKEN_KEY, data.adminToken);
            window.setTimeout(() => window.dispatchEvent(new CustomEvent('bosc-admin-token')), 1500);
          }
        })
        .catch(() => {});
    }
    return res;
  };
}
