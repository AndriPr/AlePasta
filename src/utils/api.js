async function request(path, { method = 'GET', body, pin } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (pin) headers['x-staff-pin'] = pin;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  setupSql: () => request('/api/setup-sql'),
  bootstrap: () => request('/api/bootstrap'),
  verifyPin: (pin) => request('/api/auth/verify', { method: 'POST', body: { pin } }),

  parseWaText: (text, pin) =>
    request('/api/import/parse-text', { method: 'POST', body: { text }, pin }),
  scanReceiptImage: (image, pin) =>
    request('/api/import/scan-image', { method: 'POST', body: { image }, pin }),

  createOrder: (payload, pin) =>
    request('/api/orders', { method: 'POST', body: payload, pin }),
  createOrdersBatch: (orders, pin) =>
    request('/api/orders/batch', { method: 'POST', body: { orders }, pin }),
  getOrders: (params, pin) => {
    const qs = new URLSearchParams(params || {}).toString();
    return request(`/api/orders${qs ? `?${qs}` : ''}`, { pin });
  },
  updateOrder: (id, payload, pin) =>
    request(`/api/orders/${id}`, { method: 'PATCH', body: payload, pin }),

  getAllMenus: (pin) => request('/api/menus?all=1', { pin }),
  createMenu: (payload, pin) =>
    request('/api/menus', { method: 'POST', body: payload, pin }),
  updateMenu: (id, payload, pin) =>
    request(`/api/menus/${id}`, { method: 'PUT', body: payload, pin }),
  deleteMenu: (id, pin) =>
    request(`/api/menus/${id}`, { method: 'DELETE', pin }),

  getFinance: (params, pin) => {
    const qs = new URLSearchParams(params || {}).toString();
    return request(`/api/finance${qs ? `?${qs}` : ''}`, { pin });
  },
  addFinanceEntry: (payload, pin) =>
    request('/api/finance', { method: 'POST', body: payload, pin }),
  deleteFinanceEntry: (id, pin) =>
    request(`/api/finance/${id}`, { method: 'DELETE', pin }),

  getSettings: (pin) => request('/api/settings', { pin }),
  saveSettings: (payload, pin) =>
    request('/api/settings', { method: 'PUT', body: payload, pin }),
  getShareInfo: (pin) => request('/api/share-info', { pin }),
};
