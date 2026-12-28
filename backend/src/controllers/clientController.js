import 'dotenv/config';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { recordActivity } from '../services/activityLogService.js';
import { notifyAdmins } from '../services/notificationService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';
import { sendWelcomeEmail } from '../services/emailService.js';
import { inviteLeadToOnboarding, storeOnboardingFormResponse } from '../services/clientOnboardingService.js';
import pool from '../config/postgres.js';
let initialized;
const init = () => (initialized ||= pool.query(`
  CREATE TABLE IF NOT EXISTS client_management_records (
    id TEXT PRIMARY KEY,
    record_type TEXT NOT NULL CHECK (record_type IN ('client', 'onboarding')),
    payload JSONB NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`));
const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const assertClientSetupOrigin = () => {
  const configuredUrl = String(process.env.FRONTEND_URL || '').trim();
  if (!configuredUrl) throw new Error('FRONTEND_URL is not configured.');
  const hostname = new URL(configuredUrl).hostname.toLowerCase();
  if (process.env.NODE_ENV === 'production' && ['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Production Client invitations require the deployed Vercel FRONTEND_URL.');
  }
};

export const listClientRecords = async (req, res) => {
  try {
    await init();
    const scoped = req.user?.role === 'team_lead';
    const isClient = req.user?.role === 'client';
    const result = await pool.query(`SELECT record.id, record.record_type, record.payload, record.deleted FROM client_management_records record
      WHERE (record.record_type <> 'onboarding' OR record.payload->>'submissionStatus'='submitted')
        AND ${isClient ? `(record.record_type='client' AND LOWER(record.payload->>'email')=LOWER((SELECT email FROM users WHERE id=$1)))` : scoped ? `(record.record_type <> 'client' OR EXISTS (
        SELECT 1 FROM tasks task WHERE task."teamLeadId"=$1 AND (task."clientCode"=record.id OR task."clientId"::text=record.id OR LOWER(task."clientName")=LOWER(record.payload->>'companyName'))
      ) OR record.payload->>'assignedTeamId' IN (SELECT employee.team_id FROM employees employee WHERE employee.user_id=$1))` : 'TRUE'}
      ORDER BY record.id`, scoped || isClient ? [req.user.id] : []);
    return res.json({ success: true, records: result.rows.map((row) => ({ id: row.id, type: row.record_type, payload: row.payload, deleted: row.deleted })) });
  } catch (error) {
    console.error('List client records error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load client records.' });
  }
};

export const receiveGoogleFormsOnboardingResponse = async (req, res) => {
  const canonicalSecret = String(process.env.BIZTASK_ONBOARDING_WEBHOOK_SECRET || '').trim();
  const legacySecret = String(process.env.GOOGLE_FORMS_WEBHOOK_SECRET || '').trim();
  const expected = canonicalSecret || legacySecret;
  const configuredFrom = canonicalSecret
    ? 'BIZTASK_ONBOARDING_WEBHOOK_SECRET'
    : legacySecret
      ? 'GOOGLE_FORMS_WEBHOOK_SECRET (legacy fallback)'
      : 'none';
  const supplied = String(req.get('x-google-forms-secret') || '').trim();
  if (!expected) {
    console.error('Google Forms webhook authentication is not configured.', { configuredFrom });
    return res.status(503).json({ success: false, message: 'Google Forms webhook is not configured.' });
  }
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  if (!supplied || expectedBytes.length !== suppliedBytes.length || !crypto.timingSafeEqual(expectedBytes, suppliedBytes)) {
    console.warn('Google Forms webhook authentication failed.', {
      configuredFrom,
      expectedLength: expectedBytes.length,
      suppliedLength: suppliedBytes.length,
      headerPresent: Boolean(supplied),
    });
    return res.status(401).json({ success: false, message: 'Invalid Google Forms webhook credentials.' });
  }
  try {
    await init();
    const result = await storeOnboardingFormResponse(req.body || {});
    if (!result.duplicate) notifyAdmins({
      type: 'client_onboarding', title: 'Client onboarding submitted',
      body: `${result.record.payload.companyName} submitted client onboarding details.`,
      module: 'Clients', entityId: result.record.id, targetRoute: 'clients',
      targetOptions: { initialTab: 'onboarding' }, dedupeKey: `onboarding:${result.record.id}:submitted`,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true, duplicate: result.duplicate,
      ...(result.record ? { record: result.record } : {}),
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('Google Forms onboarding synchronization failed.', { error: error.message });
    return res.status(status).json({ success: false, message: error.message || 'Failed to synchronize Google Forms response.' });
  }
};

export const saveClientRecord = async (req, res) => {
  const id = String(req.params.id || '').trim();
  const type = req.body?.type;
  const payload = req.body?.payload;
  if (!id || !['client', 'onboarding'].includes(type) || !payload || payload.id !== id) {
    return res.status(400).json({ success: false, message: 'A matching record id, type, and payload are required.' });
  }
  if (type === 'client' && (!String(payload.companyName || '').trim() || !validEmail(String(payload.email || '').trim()))) {
    return res.status(400).json({ success: false, message: 'Client company name and valid email are required.' });
  }
  if (type === 'onboarding' && !['Pending', 'Approved', 'Rejected'].includes(payload.approvalStatus)) {
    return res.status(400).json({ success: false, message: 'Invalid onboarding approval status.' });
  }
  try {
    await init();
    if (type === 'onboarding' && String(payload.approvalStatus) === 'Pending' && payload.leadId) {
      try {
        const invitation = await inviteLeadToOnboarding(payload.leadId, { allowConversion: true });
        return res.json({ success: true, invitation });
      } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Failed to send onboarding invitation.' });
      }
    }
    const db = await pool.connect();
    let previous;
    let result;
    let clientUser = null;
    let isNewClient = false;
    try {
      await db.query('BEGIN');
      previous = await db.query('SELECT record_type, payload, deleted FROM client_management_records WHERE id=$1', [id]);
      if (type === 'onboarding' && !previous.rowCount) {
        await db.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'Onboarding requests are created only after a Google Forms response is received.' });
      }
      if (type === 'client' && payload.onboardingRequestId) {
        const onboarding = await db.query(`SELECT id,payload FROM client_management_records WHERE id=$1 AND record_type='onboarding' AND deleted=FALSE FOR UPDATE`, [String(payload.onboardingRequestId)]);
        const requestPayload = onboarding.rows[0]?.payload;
        if (!requestPayload || requestPayload.submissionStatus !== 'submitted' || requestPayload.approvalStatus === 'Rejected'
          || String(requestPayload.email || '').toLowerCase() !== String(payload.email || '').toLowerCase()) {
          await db.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'A matching submitted onboarding request is required before provisioning this Client account.' });
        }
      }
      isNewClient = type === 'client' && (!previous.rowCount || previous.rows[0].deleted || previous.rows[0].record_type !== 'client');
      if (isNewClient) {
        const normalizedEmail = String(payload.email).trim().toLowerCase();
        const existingUser = await db.query('SELECT id, role FROM users WHERE LOWER(email)=LOWER($1) LIMIT 1', [normalizedEmail]);
        if (existingUser.rowCount) {
          await db.query('ROLLBACK');
          return res.status(409).json({ success: false, message: 'A user account with this email already exists.' });
        }
        const userId = crypto.randomUUID();
        const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 12);
        await db.query(`INSERT INTO users (id, "fullName", email, "contactNumber", "passwordHash", role, "accountStatus", "mustChangePassword", "isInitialSuperAdmin", "createdAt")
          VALUES ($1,$2,$3,$4,$5,'client','Active',TRUE,FALSE,NOW())`,
        [userId, String(payload.primaryContact || payload.companyName).trim(), normalizedEmail, String(payload.phone || '').trim() || null, passwordHash]);
        clientUser = { userId, fullName: String(payload.primaryContact || payload.companyName).trim(), email: normalizedEmail };
      }
      result = await db.query(`
        INSERT INTO client_management_records (id, record_type, payload, deleted)
        VALUES ($1, $2, $3::jsonb, FALSE)
        ON CONFLICT (id) DO UPDATE SET record_type = EXCLUDED.record_type, payload = EXCLUDED.payload, deleted = FALSE, updated_at = NOW()
        RETURNING id, record_type, payload
      `, [id, type, JSON.stringify(payload)]);
      if (type === 'client' && payload.onboardingRequestId) {
        await db.query(`UPDATE client_management_records SET payload=jsonb_set(jsonb_set(payload,'{approvalStatus}','"Approved"'::jsonb,TRUE),
          '{approvedAt}',to_jsonb(NOW()::text),TRUE), updated_at=NOW()
          WHERE id=$1 AND record_type='onboarding'`, [String(payload.onboardingRequestId)]);
      }
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
    recordActivity(req, {
      module: type === 'client' ? 'Clients' : 'Clients',
      action: previous.rowCount && !previous.rows[0].deleted ? 'client_record_updated' : 'client_record_created',
      entityId: id,
      description: `${previous.rowCount && !previous.rows[0].deleted ? 'Updated' : 'Created'} ${type} record ${id}.`,
      oldValue: previous.rowCount && !previous.rows[0].deleted ? previous.rows[0].payload : null,
      newValue: result.rows[0].payload,
    });
    if (type === 'onboarding' && (!previous.rowCount || previous.rows[0].deleted)) notifyAdmins({
      type: 'client_onboarding', title: 'Client onboarding submitted',
      body: `${payload.companyName || 'A client'} onboarding request is awaiting review.`,
      module: 'Clients', entityId: id, targetRoute: 'clients', targetOptions: { initialTab: 'onboarding' },
      dedupeKey: `onboarding:${id}:created`,
    }, req.user?.id);
    emitDomainEvent({
      eventType: previous.rowCount && !previous.rows[0].deleted ? SOCKET_EVENTS.CLIENT_UPDATED : SOCKET_EVENTS.CLIENT_CREATED,
      entityId: id,
      actorUserId: req.user?.id,
      rooms: ['org:management', 'role:team_lead', `client:${id}`],
      scope: { type },
      summary: { id, type },
    });

    let emailDelivery;
    if (clientUser) {
      try {
        assertClientSetupOrigin();
        const sent = await sendWelcomeEmail({ ...clientUser, role: 'client' });
        emailDelivery = { sent: true, messageId: sent.messageId };
      } catch (emailError) {
        console.error('Client welcome email failed after account creation.', { userId: clientUser.userId, error: emailError.message });
        emailDelivery = { sent: false, error: emailError.message };
      }
    }
    return res.json({ success: true, ...(emailDelivery ? { emailDelivery, message: emailDelivery.sent ? 'Client account created and password setup email sent.' : `Client account created, but password setup email failed: ${emailDelivery.error}` } : {}), record: { id, type: result.rows[0].record_type, payload: result.rows[0].payload } });
  } catch (error) {
    console.error('Save client record error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save client record.' });
  }
};

export const resendClientInvite = async (req, res) => {
  const id = String(req.params.id || '').trim();
  try {
    await init();
    const result = await pool.query(`SELECT record.payload, account.id AS user_id, account."fullName" AS full_name, account.email
      FROM client_management_records record JOIN users account ON LOWER(account.email)=LOWER(record.payload->>'email')
      WHERE record.id=$1 AND record.record_type='client' AND record.deleted=FALSE AND account.role='client'
        AND account."accountStatus"='Active' AND account."mustChangePassword"=TRUE LIMIT 1`, [id]);
    const account = result.rows[0];
    if (!account) return res.status(409).json({ success: false, message: 'An invitation can only be resent while the active Client account is awaiting password setup.' });
    assertClientSetupOrigin();
    const emailResult = await sendWelcomeEmail({ userId: account.user_id, fullName: account.full_name, email: account.email, role: 'client' });
    return res.json({ success: true, message: 'Client invitation email sent successfully.', emailDelivery: { sent: true, messageId: emailResult.messageId } });
  } catch (error) {
    console.error('Client invitation resend failed.', { clientId: id, error: error.message });
    return res.status(502).json({ success: false, message: `Invitation email failed: ${error.message}`, emailDelivery: { sent: false, error: error.message } });
  }
};

export const deleteClientRecord = async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) return res.status(400).json({ success: false, message: 'Record id is required.' });
  try {
    await init();
    const previous = await pool.query('SELECT payload FROM client_management_records WHERE id=$1 AND deleted=FALSE', [id]);
    await pool.query(`
      INSERT INTO client_management_records (id, record_type, payload, deleted)
      VALUES ($1, 'client', jsonb_build_object('id', $1::text), TRUE)
      ON CONFLICT (id) DO UPDATE SET deleted = TRUE, updated_at = NOW()
    `, [id]);
    recordActivity(req, {
      module: 'Clients', action: 'client_record_deleted', entityId: id,
      description: `Deleted client record ${id}.`, oldValue: previous.rows[0]?.payload || null,
    });
    return res.json({ success: true, message: 'Client deleted.' });
  } catch (error) {
    console.error('Delete client error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete client.' });
  }
};
