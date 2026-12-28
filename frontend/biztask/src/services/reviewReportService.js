import { API_BASE_URL } from '../config/api';

const request = async (token, path, options = {}) => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.message || `Review & Report API request failed (HTTP ${response.status}).`);
  return data;
};

export const fetchDailyReportReviews = async (token) => (await request(token, '/reviews/daily')).reviews || [];
export const saveDailyReportReview = async (token, reportId, review) =>
  (await request(token, `/reviews/daily/${encodeURIComponent(reportId)}`, { method: 'PUT', body: JSON.stringify(review) })).review;

export const downloadReviewReport = async (token, spec) => {
  const params = new URLSearchParams({
    category: spec.category,
    format: spec.format,
    startDate: spec.startDate,
    endDate: spec.endDate,
    department: spec.department,
    teamId: spec.teamId,
    employeeId: spec.employeeId,
    viewDepartment: spec.viewDepartment || 'all',
    viewEmployeeId: spec.viewEmployeeId || 'all',
    viewClientId: spec.viewClientId || 'all',
    viewStatus: spec.viewStatus || 'all',
    viewDateRangeFilter: spec.viewDateRangeFilter || 'all',
    viewSearch: spec.viewSearch || '',
  });
  const response = await fetch(`${API_BASE_URL}/reviews/export?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || `Report export failed (HTTP ${response.status}).`);
  }
  const blob = await response.blob();
  const filename = response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/)?.[1]
    || `reviews-report.${spec.format}`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
