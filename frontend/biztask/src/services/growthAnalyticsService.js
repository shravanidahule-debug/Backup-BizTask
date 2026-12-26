import { API_BASE_URL } from '../config/api';

export const fetchGrowthAnalytics = async (token, period = '') => {
  const query = period ? `?period=${encodeURIComponent(period)}` : '';
  const response = await fetch(`${API_BASE_URL}/growth-analytics${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.message || `Growth Analytics API failed (HTTP ${response.status}).`);
  }
  return data.analytics;
};

export const fetchClientGrowthMetrics = async (token, clientId = '') => {
  const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
  const response = await fetch(`${API_BASE_URL}/growth-analytics/metrics${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.message || `Client Growth Metrics API failed (HTTP ${response.status}).`);
  }
  return Array.isArray(data.metrics) ? data.metrics : [];
};

export const createClientGrowthMetric = async (token, payload) => {
  const response = await fetch(`${API_BASE_URL}/growth-analytics/metrics`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.message || `Failed to save growth metric (HTTP ${response.status}).`);
  }
  return data.metric;
};

export const updateClientGrowthMetric = async (token, id, payload) => {
  const response = await fetch(`${API_BASE_URL}/growth-analytics/metrics/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.message || `Failed to update growth metric (HTTP ${response.status}).`);
  }
  return data.metric;
};
