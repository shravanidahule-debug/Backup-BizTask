import pool from '../config/postgres.js';

const DEFAULT_NOTIFICATION_PREFERENCES = [
  { id: 'pref-tasks', label: 'Task Assignments & Review Updates', description: 'New task assignments, submissions, and review outcomes.', inApp: true, email: true, whatsapp: false, mandatory: false },
  { id: 'pref-deadlines', label: 'Upcoming & Overdue Deadlines', description: 'Tasks and active client projects approaching due dates.', inApp: true, email: true, whatsapp: false, mandatory: false },
  { id: 'pref-clients', label: 'Client Onboarding & Feedback', description: 'Client onboarding submissions and client approval feedback.', inApp: true, email: true, whatsapp: false, mandatory: false },
  { id: 'pref-meetings-content', label: 'Meetings & Content Calendar', description: 'Scheduled session reminders and publishing calendar updates.', inApp: true, email: false, whatsapp: false, mandatory: false },
  { id: 'pref-leave-finance', label: 'Leave/WFH Requests & Invoices', description: 'Attendance approvals, invoice issuances, and overdue payment alerts.', inApp: true, email: true, whatsapp: false, mandatory: false },
  { id: 'pref-daily-report', label: 'Daily Work Report 7:00 PM Reminder', description: 'Mandatory daily work report reminder by in-app notification and email.', inApp: true, email: true, whatsapp: false, mandatory: true },
  { id: 'pref-security', label: 'Critical Security & Account Protection Alerts', description: 'Critical security and account protection events.', inApp: true, email: true, whatsapp: false, mandatory: true },
];

const DEFAULT_PREFERENCES = {
  theme: 'light', language: 'en', timeZone: 'Asia/Kolkata', dateFormat: 'DD/MM/YYYY', timeFormat: '12h',
  defaultDashboardPeriod: '30d',
  privacy: { profileVisibility: 'team', showOnlineStatus: true, allowNotifications: true },
  dashboard: { showWelcome: true, showMetrics: true, compactMode: false },
};
const DATE_FORMATS = new Set(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']);
const DASHBOARD_PERIODS = new Set(['7d', '30d', '90d']);
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'BZ';

let initialized;
export const initializeSettingsTable = () => (initialized ||= pool.query(`
  CREATE TABLE IF NOT EXISTS user_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    avatar_url TEXT,
    theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'system')),
    language TEXT NOT NULL DEFAULT 'en',
    time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    push_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    notification_preferences JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`));

const parseJson = (value, fallback) => {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};
const mergeNotificationPreferences = (stored) => {
  const values = new Map((Array.isArray(parseJson(stored, [])) ? parseJson(stored, []) : []).map((item) => [item.id, item]));
  return DEFAULT_NOTIFICATION_PREFERENCES.map((pref) => {
    const saved = values.get(pref.id) || {};
    return { ...pref, inApp: pref.mandatory ? true : saved.inApp ?? pref.inApp, email: pref.mandatory ? true : saved.email ?? pref.email, whatsapp: pref.mandatory ? pref.whatsapp : saved.whatsapp ?? pref.whatsapp };
  });
};
const mapSettings = (row) => {
  const stored = parseJson(row.preferences, {});
  const preferences = {
    ...DEFAULT_PREFERENCES,
    ...stored,
    timeZone: row.time_zone || stored.timeZone || DEFAULT_PREFERENCES.timeZone,
    privacy: { ...DEFAULT_PREFERENCES.privacy, ...(stored.privacy || {}) },
    dashboard: { ...DEFAULT_PREFERENCES.dashboard, ...(stored.dashboard || {}) },
  };
  return {
    profile: { name: row.fullName, email: row.email, phone: row.contactNumber || '', avatarUrl: row.avatar_url || row.employee_avatar_url || null, role: row.role, department: row.department || '', teamName: row.team_name || '' },
    generalPreferences: preferences,
    notificationPreferences: mergeNotificationPreferences(row.notification_preferences),
    emailNotifications: row.email_notifications ?? true,
    pushNotifications: row.push_notifications ?? true,
    organization: stored.organization || {
      organizationName: 'BizLeap Technologies', contactEmail: 'operations@bizleap.in', contactPhone: '+91 22 4890 1200', website: 'https://bizleap.in', address: 'Lower Parel, Mumbai, Maharashtra, India',
    },
  };
};
const loadOwnSettings = async (userId) => {
  await initializeSettingsTable();
  await pool.query(`INSERT INTO user_settings (user_id, avatar_url, notification_preferences)
    SELECT account.id, employee.avatar_url, $2::jsonb FROM users account
    LEFT JOIN employees employee ON employee.user_id=account.id WHERE account.id=$1
    ON CONFLICT (user_id) DO NOTHING`, [userId, JSON.stringify(DEFAULT_NOTIFICATION_PREFERENCES)]);
  const result = await pool.query(`
    SELECT account.id, account."fullName", account.email, account."contactNumber", account.role,
      setting.avatar_url, setting.theme, setting.language, setting.time_zone,
      setting.email_notifications, setting.push_notifications, setting.preferences, setting.notification_preferences,
      employee.avatar_url AS employee_avatar_url, employee.department, employee.team_name
    FROM users account
    LEFT JOIN user_settings setting ON setting.user_id=account.id
    LEFT JOIN employees employee ON employee.user_id=account.id OR LOWER(employee.email)=LOWER(account.email)
    WHERE account.id=$1
  `, [userId]);
  return result.rows[0] ? mapSettings(result.rows[0]) : null;
};

export const getMySettings = async (req, res) => {
  try {
    const settings = await loadOwnSettings(req.user.id);
    if (!settings) return res.status(404).json({ success: false, message: 'User account not found.' });
    return res.json({ success: true, settings });
  } catch (error) {
    console.error('Get user settings error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load settings.' });
  }
};

const validatePreferences = (input, current) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { value: current };
  if (input.privacy != null && (typeof input.privacy !== 'object' || Array.isArray(input.privacy))) return { error: 'Privacy preferences are invalid.' };
  if (input.dashboard != null && (typeof input.dashboard !== 'object' || Array.isArray(input.dashboard))) return { error: 'Dashboard preferences are invalid.' };
  const value = { ...current, ...input };
  if (!['light', 'dark', 'system'].includes(value.theme)) return { error: 'Theme must be light, dark, or system.' };
  if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(value.language)) return { error: 'Language must be a valid locale code.' };
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }); } catch { return { error: 'Time zone is invalid.' }; }
  if (!DATE_FORMATS.has(value.dateFormat) || !['12h', '24h'].includes(value.timeFormat) || !DASHBOARD_PERIODS.has(value.defaultDashboardPeriod)) return { error: 'Date, time, or dashboard preference is invalid.' };
  const privacy = { ...current.privacy, ...(input.privacy || {}) };
  if (!['private', 'team', 'public'].includes(privacy.profileVisibility) || typeof privacy.showOnlineStatus !== 'boolean' || typeof privacy.allowNotifications !== 'boolean') return { error: 'Privacy preferences are invalid.' };
  const dashboard = { ...current.dashboard, ...(input.dashboard || {}) };
  if (['showWelcome', 'showMetrics', 'compactMode'].some((key) => typeof dashboard[key] !== 'boolean')) return { error: 'Dashboard preferences are invalid.' };
  return { value: { ...value, privacy, dashboard } };
};

const validateNotificationPreferences = (input, current) => {
  if (input === undefined) return { value: current };
  if (!Array.isArray(input)) return { error: 'Notification preferences must be an array.' };
  const requested = new Map(input.map((item) => [item?.id, item]));
  if (input.some((item) => !DEFAULT_NOTIFICATION_PREFERENCES.some((pref) => pref.id === item?.id))) return { error: 'Notification preference id is invalid.' };
  if (input.some((item) => !item || Object.keys(item).some((key) => ['inApp', 'email', 'whatsapp'].includes(key) && typeof item[key] !== 'boolean'))) return { error: 'Notification preference channel values must be true or false.' };
  return { value: DEFAULT_NOTIFICATION_PREFERENCES.map((pref) => {
    const item = requested.get(pref.id) || current.find((saved) => saved.id === pref.id) || pref;
    return { ...pref, inApp: pref.mandatory ? true : item.inApp ?? pref.inApp, email: pref.mandatory ? true : item.email ?? pref.email, whatsapp: pref.mandatory ? pref.whatsapp : item.whatsapp ?? pref.whatsapp };
  }) };
};

export const updateMySettings = async (req, res) => {
  const body = req.body || {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ success: false, message: 'Settings payload must be an object.' });
  const profileInput = body.profile || {};
  const organizationInput = body.organization;
  if (organizationInput !== undefined && !['super_admin', 'admin'].includes(req.user?.role)) return res.status(403).json({ success: false, message: 'Only administrators can update organization settings.' });
  if (organizationInput !== undefined && (!organizationInput || typeof organizationInput !== 'object' || Array.isArray(organizationInput))) return res.status(400).json({ success: false, message: 'Organization settings must be an object.' });
  if (profileInput && (typeof profileInput !== 'object' || Array.isArray(profileInput))) return res.status(400).json({ success: false, message: 'Profile settings must be an object.' });
  const allowedProfileFields = ['name', 'email', 'phone', 'avatarUrl'];
  if (Object.keys(profileInput).some((key) => !allowedProfileFields.includes(key))) return res.status(400).json({ success: false, message: 'Profile contains unsupported fields.' });
  const name = profileInput.name === undefined ? undefined : String(profileInput.name).trim();
  const email = profileInput.email === undefined ? undefined : String(profileInput.email).trim().toLowerCase();
  const phone = profileInput.phone === undefined ? undefined : String(profileInput.phone).trim();
  const avatarUrl = profileInput.avatarUrl === undefined ? undefined : String(profileInput.avatarUrl || '');
  if (name !== undefined && (!name || name.length > 120)) return res.status(400).json({ success: false, message: 'Name must be between 1 and 120 characters.' });
  if (email !== undefined && (!validEmail(email) || email.length > 254)) return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  if (phone !== undefined && phone.length > 40) return res.status(400).json({ success: false, message: 'Phone number is too long.' });
  if (avatarUrl !== undefined && avatarUrl.length > 2_000_000) return res.status(400).json({ success: false, message: 'Avatar image exceeds the 2 MB limit.' });

  const client = await pool.connect();
  try {
    await initializeSettingsTable();
    await client.query('BEGIN');
    const userResult = await client.query('SELECT id, "fullName", email, "contactNumber" FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    if (!userResult.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'User account not found.' }); }
    const user = userResult.rows[0];
    const nextName = name ?? user.fullName;
    const nextEmail = email ?? user.email;
    const nextPhone = phone ?? user.contactNumber ?? '';
    if (name !== undefined || email !== undefined || phone !== undefined) {
      await client.query('UPDATE users SET "fullName"=$1,email=$2,"contactNumber"=$3 WHERE id=$4', [nextName, nextEmail, nextPhone || null, req.user.id]);
      await client.query('UPDATE employees SET full_name=$1,initials=$2,email=$3,contact_number=$4 WHERE user_id=$5 OR LOWER(email)=LOWER($6)', [nextName, initials(nextName), nextEmail, nextPhone || null, req.user.id, user.email]);
    }
    const currentSettings = await client.query('SELECT avatar_url, preferences, notification_preferences FROM user_settings WHERE user_id=$1', [req.user.id]);
    const stored = currentSettings.rows[0] || {};
    const currentPreferences = { ...DEFAULT_PREFERENCES, ...parseJson(stored.preferences, {}), privacy: { ...DEFAULT_PREFERENCES.privacy, ...(parseJson(stored.preferences, {}).privacy || {}) }, dashboard: { ...DEFAULT_PREFERENCES.dashboard, ...(parseJson(stored.preferences, {}).dashboard || {}) } };
    const general = validatePreferences(body.generalPreferences, currentPreferences);
    if (general.error) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: general.error }); }
    const notificationPreferences = mergeNotificationPreferences(stored.notification_preferences);
    const notificationResult = validateNotificationPreferences(body.notificationPreferences, notificationPreferences);
    if (notificationResult.error) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: notificationResult.error }); }
    const emailEnabled = notificationResult.value.some((pref) => pref.email);
    const pushEnabled = notificationResult.value.some((pref) => pref.inApp);
    const nextPreferences = { ...general.value };
    if (organizationInput !== undefined) {
      const organization = Object.fromEntries(['organizationName', 'contactEmail', 'contactPhone', 'website', 'address'].map((key) => [key, String(organizationInput[key] || '').trim()]));
      if (!organization.organizationName || organization.organizationName.length > 160 || !validEmail(organization.contactEmail) || organization.contactPhone.length > 40 || organization.website.length > 500 || organization.address.length > 1000) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Organization name, valid contact email, and valid contact details are required.' });
      }
      nextPreferences.organization = organization;
    } else {
      const existingPreferences = parseJson(stored.preferences, {});
      if (existingPreferences.organization) nextPreferences.organization = existingPreferences.organization;
    }
    await client.query(`
      INSERT INTO user_settings (user_id, avatar_url, theme, language, time_zone, email_notifications, push_notifications, preferences, notification_preferences, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,NOW())
      ON CONFLICT (user_id) DO UPDATE SET avatar_url=CASE WHEN $10::boolean THEN $2 ELSE user_settings.avatar_url END, theme=$3, language=$4, time_zone=$5,
        email_notifications=$6, push_notifications=$7, preferences=$8::jsonb, notification_preferences=$9::jsonb, updated_at=NOW()
    `, [req.user.id, avatarUrl === undefined ? stored.avatar_url || null : avatarUrl || null, general.value.theme, general.value.language, general.value.timeZone,
      emailEnabled, pushEnabled, JSON.stringify(nextPreferences), JSON.stringify(notificationResult.value), avatarUrl !== undefined]);
    if (avatarUrl !== undefined) await client.query('UPDATE employees SET avatar_url=$1 WHERE user_id=$2 OR LOWER(email)=LOWER($3)', [avatarUrl || null, req.user.id, user.email]);
    await client.query('COMMIT');
    const settings = await loadOwnSettings(req.user.id);
    return res.json({ success: true, settings });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'That email address is already in use.' });
    console.error('Update user settings error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save settings.' });
  } finally {
    client.release();
  }
};
