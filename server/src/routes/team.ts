import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, type AuthedRequest } from '../auth.js';
import { execute, queryAll, queryOne } from '../db.js';

const router = Router();
router.use(requireAuth, requireRole('owner'));

interface TeamMemberRow {
  id: string;
  owner_user_id: string;
  member_email: string;
  display_name: string;
  role: 'manager' | 'staff';
  status: string;
  created_at: string;
}

router.get('/', (req: AuthedRequest, res) => {
  const rows = queryAll<TeamMemberRow>(
    `SELECT * FROM team_members WHERE owner_user_id = ? ORDER BY created_at DESC`,
    [req.user!.id]
  );
  res.json({
    members: rows.map((r) => ({
      id: r.id,
      email: r.member_email,
      displayName: r.display_name,
      role: r.role,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
});

router.post('/', (req: AuthedRequest, res) => {
  const schema = z.object({
    email: z.string().trim().email('Enter a valid staff email.'),
    displayName: z.string().trim().min(1).max(80).optional().default(''),
    role: z.enum(['manager', 'staff']).default('staff'),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid team invite.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const existing = queryOne<{ id: string }>(
    `SELECT id FROM team_members WHERE owner_user_id = ? AND member_email = ?`,
    [req.user!.id, email]
  );
  if (existing) {
    res.status(409).json({ error: 'This team member is already invited.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  execute(
    `INSERT INTO team_members (id, owner_user_id, member_email, display_name, role, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'invited', ?)`,
    [id, req.user!.id, email, parsed.data.displayName || email.split('@')[0], parsed.data.role, now]
  );

  res.status(201).json({
    member: {
      id,
      email,
      displayName: parsed.data.displayName || email.split('@')[0],
      role: parsed.data.role,
      status: 'invited',
      createdAt: now,
    },
  });
});

router.delete('/:id', (req: AuthedRequest, res) => {
  const existing = queryOne<{ id: string }>(
    `SELECT id FROM team_members WHERE id = ? AND owner_user_id = ?`,
    [req.params.id, req.user!.id]
  );
  if (!existing) {
    res.status(404).json({ error: 'Team member not found.' });
    return;
  }
  execute(`DELETE FROM team_members WHERE id = ? AND owner_user_id = ?`, [
    existing.id,
    req.user!.id,
  ]);
  res.json({ deletedId: existing.id });
});

export default router;
