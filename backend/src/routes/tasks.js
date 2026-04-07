import { queryAll, queryOne, run } from '../db.js';

export default async function tasksRouter(fastify, options) {
  // GET /api/tasks - Get all tasks for device
  fastify.get('/', async (request, reply) => {
    const { planDate, type, status, limit = 1000, offset = 0 } = request.query;
    const deviceId = request.deviceId;

    let sql = 'SELECT * FROM tasks WHERE device_id = ?';
    const params = [deviceId];

    if (planDate) {
      sql += ' AND plan_date = ?';
      params.push(planDate);
    }

    if (type) {
      sql += ' AND type = ?';
      params.push(type);
    }

    // Status filtering
    if (status) {
      const today = new Date().toISOString().split('T')[0];
      switch (status) {
        case 'overdue':
          sql += ' AND plan_date < ? AND end_time IS NULL AND abandoned = 0';
          params.push(today);
          break;
        case 'pending':
          sql += ' AND plan_date >= ? AND start_time IS NULL AND end_time IS NULL AND abandoned = 0';
          params.push(today);
          break;
        case 'in_progress':
          sql += ' AND start_time IS NOT NULL AND end_time IS NULL AND abandoned = 0';
          break;
        case 'completed':
          sql += ' AND end_time IS NOT NULL';
          break;
        case 'abandoned':
          sql += ' AND abandoned = 1';
          break;
      }
    }

    sql += ' ORDER BY plan_date ASC, priority ASC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    try {
      const tasks = queryAll(sql, params);
      return {
        success: true,
        data: tasks.map(formatTask)
      };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to fetch tasks' };
    }
  });

  // GET /api/tasks/:id - Get single task
  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params;
    const deviceId = request.deviceId;

    try {
      const task = queryOne('SELECT * FROM tasks WHERE id = ? AND device_id = ?', [id, deviceId]);
      if (!task) {
        reply.code(404);
        return { success: false, error: 'Task not found' };
      }
      return { success: true, data: formatTask(task) };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to fetch task' };
    }
  });

  // POST /api/tasks - Create task
  fastify.post('/', async (request, reply) => {
    const deviceId = request.deviceId;
    const task = request.body;

    if (!task.name || !task.planDate) {
      reply.code(400);
      return { success: false, error: 'Name and planDate are required' };
    }

    const now = new Date().toISOString();
    const id = task.id || crypto.randomUUID();

    try {
      run(`
        INSERT INTO tasks (id, device_id, name, priority, type, plan_date, estimate, start_time, end_time, abandoned, note, recurring, repeat_frequency, repeat_days, cycle_end_date, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id,
        deviceId,
        task.name,
        task.priority || 3,
        task.type || '其他',
        task.planDate,
        task.estimate || 0,
        task.startTime || null,
        task.endTime || null,
        task.abandoned ? 1 : 0,
        task.note || '',
        task.recurring ? 1 : 0,
        task.repeatFrequency || '',
        JSON.stringify(task.repeatDays || []),
        task.cycleEndDate || null,
        now,
        now
      ]);

      const created = queryOne('SELECT * FROM tasks WHERE id = ?', [id]);
      return { success: true, data: formatTask(created) };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to create task' };
    }
  });

  // PUT /api/tasks/:id - Update task
  fastify.put('/:id', async (request, reply) => {
    const { id } = request.params;
    const deviceId = request.deviceId;
    const task = request.body;

    try {
      // Check if task exists and belongs to device
      const existing = queryOne('SELECT id FROM tasks WHERE id = ? AND device_id = ?', [id, deviceId]);
      if (!existing) {
        reply.code(404);
        return { success: false, error: 'Task not found' };
      }

      const now = new Date().toISOString();

      run(`
        UPDATE tasks SET
          name = ?,
          priority = ?,
          type = ?,
          plan_date = ?,
          estimate = ?,
          start_time = ?,
          end_time = ?,
          abandoned = ?,
          note = ?,
          recurring = ?,
          repeat_frequency = ?,
          repeat_days = ?,
          cycle_end_date = ?,
          updated_at = ?
        WHERE id = ? AND device_id = ?
      `, [
        task.name,
        task.priority || 3,
        task.type || '其他',
        task.planDate,
        task.estimate || 0,
        task.startTime || null,
        task.endTime || null,
        task.abandoned ? 1 : 0,
        task.note || '',
        task.recurring ? 1 : 0,
        task.repeatFrequency || '',
        JSON.stringify(task.repeatDays || []),
        task.cycleEndDate || null,
        now,
        id,
        deviceId
      ]);

      const updated = queryOne('SELECT * FROM tasks WHERE id = ?', [id]);
      return { success: true, data: formatTask(updated) };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to update task' };
    }
  });

  // DELETE /api/tasks/:id - Delete task
  fastify.delete('/:id', async (request, reply) => {
    const { id } = request.params;
    const deviceId = request.deviceId;

    try {
      // First check if task exists
      const existing = queryOne('SELECT id FROM tasks WHERE id = ? AND device_id = ?', [id, deviceId]);
      if (!existing) {
        reply.code(404);
        return { success: false, error: 'Task not found' };
      }

      run('DELETE FROM tasks WHERE id = ? AND device_id = ?', [id, deviceId]);
      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to delete task' };
    }
  });

  // DELETE /api/tasks - Batch delete
  fastify.post('/batch-delete', async (request, reply) => {
    const deviceId = request.deviceId;
    const { ids } = request.body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      reply.code(400);
      return { success: false, error: 'IDs array is required' };
    }

    try {
      let deleted = 0;
      for (const id of ids) {
        const result = run('DELETE FROM tasks WHERE id = ? AND device_id = ?', [id, deviceId]);
        deleted += result.changes;
      }
      return { success: true, deleted };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to delete tasks' };
    }
  });
}

function formatTask(task) {
  return {
    id: task.id,
    name: task.name,
    priority: task.priority,
    type: task.type,
    planDate: task.plan_date,
    estimate: task.estimate,
    startTime: task.start_time,
    endTime: task.end_time,
    abandoned: !!task.abandoned,
    note: task.note,
    recurring: !!task.recurring,
    repeatFrequency: task.repeat_frequency,
    repeatDays: JSON.parse(task.repeat_days || '[]'),
    cycleEndDate: task.cycle_end_date,
    createdAt: task.created_at,
    updatedAt: task.updated_at
  };
}
