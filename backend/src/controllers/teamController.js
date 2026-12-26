import crypto from 'node:crypto';
import pool from '../config/postgres.js';
import { recordActivity } from '../services/activityLogService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';
import { initializeSettingsTable } from './settingsController.js';

let initialized;
const initializeTeamsTable = () =>
  (initialized ||= pool.query(`
    CREATE TABLE IF NOT EXISTS team_management_records (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      team_lead_id TEXT,
      team_lead_name TEXT,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
      member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `));

const mapPublicMember = (row) => ({
  id: row.employee_code,
  fullName: row.full_name,
  initials: row.initials,
  avatarUrl: row.avatar_url || null,
  email: row.email,
  contactNumber: row.contact_number || '',
  designation: row.designation,
  department: row.department,
  teamId: row.team_id || '',
  teamName: row.team_name || '',
  role: row.role,
  status: row.status || 'Active',
  responsibilities: Array.isArray(row.responsibilities) ? row.responsibilities : [],
});

const mapTeamRow = (row) => ({
  id: row.id,
  name: row.name,
  department: row.department,
  teamLeadId: row.team_lead_id || null,
  teamLeadName: row.team_lead_name || 'Leadership',
  description: row.description || '',
  status: row.status || 'Active',
  memberIds: Array.isArray(row.member_ids) ? row.member_ids : [],
});

export const getMyTeam = async (req, res) => {
  try {
    await initializeTeamsTable();
    const userRes = await pool.query(
      `SELECT id, email, "fullName" FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id],
    );
    const user = userRes.rows[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const meRes = await pool.query(
      `SELECT * FROM employees WHERE user_id = $1 OR LOWER(email) = LOWER($2) LIMIT 1`,
      [user.id, user.email],
    );
    const me = meRes.rows[0];

    if (!me) {
      return res.status(200).json({
        success: true,
        team: null,
        members: [],
      });
    }

    await initializeSettingsTable();

    const membersRes = me.team_id
      ? await pool.query(
          `SELECT e.*, COALESCE(NULLIF(us.avatar_url, ''), NULLIF(e.avatar_url, '')) AS avatar_url
           FROM employees e
           LEFT JOIN user_settings us ON us.user_id = e.user_id
           WHERE e.team_id = $1 OR e.employee_code = $2
           ORDER BY CASE WHEN e.role = 'Team Lead' THEN 0 ELSE 1 END, e.full_name ASC`,
          [me.team_id, me.reporting_manager_id || ''],
        )
      : await pool.query(
          `SELECT e.*, COALESCE(NULLIF(us.avatar_url, ''), NULLIF(e.avatar_url, '')) AS avatar_url
           FROM employees e
           LEFT JOIN user_settings us ON us.user_id = e.user_id
           WHERE e.department = $1
           ORDER BY CASE WHEN e.role = 'Team Lead' THEN 0 ELSE 1 END, e.full_name ASC`,
          [me.department],
        );

    const members = membersRes.rows.map(mapPublicMember);
    const teamLead =
      members.find((m) => m.role === 'Team Lead') ||
      members.find((m) => m.id === me.reporting_manager_id) ||
      null;

    const team = {
      id: me.team_id || `dept-${me.department.toLowerCase().replace(/\s+/g, '-')}`,
      name: me.team_name || `${me.department} Team`,
      department: me.department,
      status: 'Active',
      description: `Collaborates on ${me.department} deliverables and operational milestones.`,
      teamLeadId: teamLead?.id || me.reporting_manager_id || null,
      teamLeadName: teamLead?.fullName || me.reporting_manager_name || 'Leadership',
    };

    return res.status(200).json({
      success: true,
      team,
      members,
    });
  } catch (error) {
    console.error('Get my team error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load team details.',
    });
  }
};

export const listTeams = async (req, res) => {
  try {
    await initializeTeamsTable();

    const storedRes = await pool.query(
      `SELECT * FROM team_management_records ORDER BY name ASC`,
    );
    const storedMap = new Map(storedRes.rows.map((row) => [row.id, mapTeamRow(row)]));

    const empRes = await pool.query(
      `SELECT team_id, team_name, department,
              MAX(CASE WHEN role = 'Team Lead' THEN employee_code END) AS lead_code,
              MAX(CASE WHEN role = 'Team Lead' THEN full_name END) AS lead_name,
              ARRAY_AGG(employee_code ORDER BY employee_code) AS member_codes
       FROM employees
       WHERE team_id IS NOT NULL AND team_id <> ''
       GROUP BY team_id, team_name, department
       ORDER BY team_name ASC`,
    );

    for (const row of empRes.rows) {
      if (!storedMap.has(row.team_id)) {
        storedMap.set(row.team_id, {
          id: row.team_id,
          name: row.team_name || row.department,
          department: row.department,
          teamLeadId: row.lead_code || null,
          teamLeadName: row.lead_name || 'Leadership',
          description: `${row.department} delivery team.`,
          status: 'Active',
          memberIds: Array.isArray(row.member_codes) ? row.member_codes : [],
        });
      }
    }

    let teams = [...storedMap.values()];
    if (req.user?.role === 'team_lead') {
      const leadRes = await pool.query(
        `SELECT employee_code, team_id FROM employees WHERE user_id = $1 LIMIT 1`,
        [req.user.id],
      );
      const lead = leadRes.rows[0];
      if (lead) {
        teams = teams.filter(
          (t) => t.teamLeadId === lead.employee_code || t.id === lead.team_id,
        );
      }
    }

    return res.status(200).json({ success: true, teams });
  } catch (error) {
    console.error('List teams error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load teams.',
    });
  }
};

export const saveTeam = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Only administrators can manage teams.' });
  }

  const name = String(req.body?.name || '').trim();
  const department = String(req.body?.department || '').trim();
  const teamLeadId = req.body?.teamLeadId ? String(req.body.teamLeadId).trim() : null;
  const description = String(req.body?.description || '').trim();
  const status = req.body?.status === 'Inactive' ? 'Inactive' : 'Active';
  const memberIds = Array.isArray(req.body?.memberIds)
    ? [...new Set(req.body.memberIds.map((m) => String(m).trim()).filter(Boolean))]
    : [];

  if (!name || !department) {
    return res.status(400).json({ success: false, message: 'Team name and department are required.' });
  }

  const client = await pool.connect();
  try {
    await initializeTeamsTable();
    await client.query('BEGIN');

    const teamId = String(req.params.id || req.body?.id || '').trim() || `TM-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    if (memberIds.length > 0) {
      const members = await client.query(
        `SELECT employee_code, team_id FROM employees WHERE employee_code = ANY($1::text[]) FOR UPDATE`,
        [memberIds],
      );
      if (members.rowCount !== memberIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'One or more selected team members could not be found.' });
      }
      if (members.rows.some((member) => member.team_id && member.team_id !== teamId)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'A selected employee already belongs to another team.' });
      }
    }
    let teamLeadName = String(req.body?.teamLeadName || '').trim() || 'Leadership';
    if (teamLeadId) {
      const leadRow = await client.query(
        `SELECT full_name FROM employees WHERE employee_code = $1 LIMIT 1`,
        [teamLeadId],
      );
      if (leadRow.rows[0]?.full_name) teamLeadName = leadRow.rows[0].full_name;
    }

    const existingRes = await client.query(
      `SELECT * FROM team_management_records WHERE id = $1 LIMIT 1`,
      [teamId],
    );
    const isUpdate = existingRes.rowCount > 0;

    const savedRes = await client.query(
      `INSERT INTO team_management_records (id, name, department, team_lead_id, team_lead_name, description, status, member_ids, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             department = EXCLUDED.department,
             team_lead_id = EXCLUDED.team_lead_id,
             team_lead_name = EXCLUDED.team_lead_name,
             description = EXCLUDED.description,
             status = EXCLUDED.status,
             member_ids = EXCLUDED.member_ids,
             updated_at = NOW()
       RETURNING *`,
      [teamId, name, department, teamLeadId, teamLeadName, description, status, JSON.stringify(memberIds)],
    );

    const allAssigned = [...new Set([...(teamLeadId ? [teamLeadId] : []), ...memberIds])];
    if (allAssigned.length > 0) {
      await client.query(
        `UPDATE employees
         SET team_id = $1,
             team_name = $2,
             reporting_manager_id = CASE WHEN employee_code = $3 THEN reporting_manager_id ELSE $3 END,
             reporting_manager_name = CASE WHEN employee_code = $3 THEN reporting_manager_name ELSE $4 END,
             updated_at = NOW()
         WHERE employee_code = ANY($5::text[])`,
        [teamId, name, teamLeadId, teamLeadName, allAssigned],
      );
    }

    await client.query('COMMIT');

    const savedTeam = mapTeamRow(savedRes.rows[0]);
    recordActivity(req, {
      module: 'Teams',
      action: isUpdate ? 'team_updated' : 'team_created',
      entityId: savedTeam.id,
      description: `${isUpdate ? 'Updated' : 'Created'} team ${savedTeam.name}.`,
    });

    emitDomainEvent({
      eventType: isUpdate ? SOCKET_EVENTS.TEAM_UPDATED : SOCKET_EVENTS.TEAM_CREATED,
      entityId: savedTeam.id,
      actorUserId: req.user.id,
      rooms: ['org:management', 'role:team_lead', `team:${savedTeam.id}`],
      scope: { teamId: savedTeam.id, department: savedTeam.department },
      summary: { name: savedTeam.name },
    });

    return res.status(isUpdate ? 200 : 201).json({
      success: true,
      team: savedTeam,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Save team error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save team.' });
  } finally {
    client.release();
  }
};

export const deleteTeam = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Only administrators can delete teams.' });
  }
  const teamId = String(req.params.id || '').trim();
  if (!teamId) return res.status(400).json({ success: false, message: 'Team ID is required.' });

  try {
    await initializeTeamsTable();
    await pool.query(`DELETE FROM team_management_records WHERE id = $1`, [teamId]);
    await pool.query(
      `UPDATE employees SET team_id = NULL, team_name = NULL, updated_at = NOW() WHERE team_id = $1`,
      [teamId],
    );

    emitDomainEvent({
      eventType: SOCKET_EVENTS.TEAM_DELETED,
      entityId: teamId,
      actorUserId: req.user.id,
      rooms: ['org:management', 'role:team_lead', `team:${teamId}`],
      scope: { teamId },
    });

    return res.json({ success: true, message: `Team ${teamId} deleted.` });
  } catch (error) {
    console.error('Delete team error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete team.' });
  }
};
