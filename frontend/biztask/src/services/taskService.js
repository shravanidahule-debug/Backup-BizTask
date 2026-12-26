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

export const fetchTasks = async (token) => {
  const response = await fetch(`${API_BASE_URL}/tasks`, {
    method: 'GET',
    headers: buildAuthHeaders(token),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to load tasks.');
  }
  return data.tasks || [];
};

export const createTask = async (token, payload) => {
  const response = await fetch(`${API_BASE_URL}/tasks`, {
    method: 'POST',
    headers: buildAuthHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to create task.');
  }
  return data.task;
};

export const updateTask = async (token, taskId, payload) => {
  const response = await fetch(`${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to update task.');
  }
  return data.task;
};

export const uploadTaskDeliverable = async (token, taskId, deliverableId, file) => {
  const response = await fetch(`${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}/deliverables/file`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-Deliverable-Id': deliverableId,
    },
    body: file,
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) throw new Error(data.message || `Unable to upload deliverable (HTTP ${response.status}).`);
  return data.deliverable;
};

export const fetchTaskDeliverable = async (token, taskId, deliverableId, { preview = false } = {}) => {
  const url = `${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}/deliverables/${encodeURIComponent(deliverableId)}/file${preview ? '?preview=1' : ''}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const data = await parseJsonSafe(response);
    throw new Error(data.message || `Unable to retrieve submitted file (HTTP ${response.status}).`);
  }
  return response.blob();
};

export const downloadTaskDeliverable = async (token, taskId, deliverable) => {
  const blob = await fetchTaskDeliverable(token, taskId, deliverable.id);
  const objectUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = deliverable.name || 'deliverable';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
};

export const submitClientTaskReview = async (token, taskId, payload) => {
  const response = await fetch(`${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}/client-review`, {
    method: 'PATCH',
    headers: buildAuthHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) throw new Error(data.message || 'Unable to save client feedback.');
  return data.task;
};

export const deleteTask = async (token, taskId) => {
  const response = await fetch(`${API_BASE_URL}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(token),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to delete task.');
  }
  return data;
};
