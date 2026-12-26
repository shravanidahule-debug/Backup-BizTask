import { API_BASE_URL } from '../config/api';

const parseJsonSafe = async (response) => {
  try {
    return await response.json();
  } catch {
    return {};
  }
};

const buildAuthHeaders = (token, includeJson = false) => ({
  ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
  Authorization: `Bearer ${token}`,
});

export const fetchEmployees = async (token) => {
  const response = await fetch(`${API_BASE_URL}/employees`, {
    method: 'GET',
    headers: buildAuthHeaders(token),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to load employees.');
  }
  return data.employees || [];
};

export const createEmployee = async (token, payload) => {
  const response = await fetch(`${API_BASE_URL}/employees`, {
    method: 'POST',
    headers: buildAuthHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to create employee.');
  }
  return { ...data.employee, emailDelivery: data.emailDelivery || { sent: false } };
};

export const resendEmployeeInvite = async (token, employeeId) => {
  const response = await fetch(
    `${API_BASE_URL}/employees/${encodeURIComponent(employeeId)}/resend-invite`,
    { method: 'POST', headers: buildAuthHeaders(token, true), body: JSON.stringify({}) },
  );
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to resend invitation email.');
  }
  return data.emailDelivery;
};

export const updateEmployee = async (token, employeeId, payload) => {
  const response = await fetch(`${API_BASE_URL}/employees/${encodeURIComponent(employeeId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to update employee.');
  }
  return data.employee;
};

export const updateEmployeeStatus = async (token, employeeId, status) => {
  const response = await fetch(
    `${API_BASE_URL}/employees/${encodeURIComponent(employeeId)}/status`,
    {
      method: 'PATCH',
      headers: buildAuthHeaders(token, true),
      body: JSON.stringify({ status }),
    },
  );
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to update employee status.');
  }
  return data.employee;
};

export const updateEmployeeRole = async (token, employeeId, role) => {
  const response = await fetch(
    `${API_BASE_URL}/employees/${encodeURIComponent(employeeId)}/role`,
    {
      method: 'PATCH',
      headers: buildAuthHeaders(token, true),
      body: JSON.stringify({ role }),
    },
  );
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to update employee role.');
  }
  return data.employee;
};

export const updatePortalAccountStatus = async (token, userId, status) => {
  const response = await fetch(`${API_BASE_URL}/employees/accounts/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH', headers: buildAuthHeaders(token, true), body: JSON.stringify({ status }),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) throw new Error(data.message || 'Unable to update account status.');
  return data.account;
};

export const resetPortalAccountPassword = async (token, userId) => {
  const response = await fetch(`${API_BASE_URL}/employees/accounts/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST', headers: buildAuthHeaders(token, true), body: JSON.stringify({}),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) throw new Error(data.message || 'Unable to reset account password.');
  return data;
};
