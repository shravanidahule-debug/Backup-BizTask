import { API_BASE_URL } from '../config/api';

const request = async (token, path, options = {}) => {
  const response = await fetch(`${API_BASE_URL}/leads${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.message || `Lead API request failed (HTTP ${response.status}).`);
  return data;
};

export const fetchLeads = (token) => request(token, '/');
export const createLead = (token, lead) => request(token, '/', { method: 'POST', body: JSON.stringify(lead) });
export const updateLead = (token, lead) => request(token, `/${encodeURIComponent(lead.id)}`, { method: 'PATCH', body: JSON.stringify(lead) });
export const updateLeadStage = (token, id, stage) => request(token, `/${encodeURIComponent(id)}/stage`, { method: 'PATCH', body: JSON.stringify({ stage }) });
export const sendLeadOnboardingInvitation = (token, id) =>
  request(token, `/${encodeURIComponent(id)}/onboarding-invitation`, { method: 'POST' });
