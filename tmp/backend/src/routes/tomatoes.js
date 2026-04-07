import { queryAll, queryOne, run } from '../db.js';

export default async function tomatoesRouter(fastify, options) {
  // GET /api/tomatoes - Get all tomato records for device
  fastify.get('/', async (request, reply) => {
    const { date, type, limit = 1000, offset = 0 } = request.query;
    const deviceId = request.deviceId;

    let sql = 'SELECT * FROM tomato_records WHERE device_id = ?';
    const params = [deviceId];

    if (date) {
      sql += ' AND date = ?';
      params.push(date);
    }

    if (type) {
      sql += ' AND type = ?';
      params.push(type);
    }

    sql += ' ORDER BY date DESC, id DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    try {
      const records = queryAll(sql, params);
      return {
        success: true,
        data: records.map(formatTomato)
      };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to fetch tomato records' };
    }
  });

  // GET /api/tomatoes/stats - Get statistics
  fastify.get('/stats', async (request, reply) => {
    const deviceId = request.deviceId;
    const today = new Date().toISOString().split('T')[0];

    try {
      const stats = {
        stock: 0,
        todayNew: 0,
        todayUsed: 0,
        totalNew: 0,
        totalUsed: 0
      };

      // Calculate stock (cumulative)
      const allRecords = queryAll('SELECT * FROM tomato_records WHERE device_id = ? ORDER BY date ASC, id ASC', [deviceId]);
      let runningTotal = 0;
      allRecords.forEach(record => {
        if (record.type === '新增') {
          runningTotal += record.count;
          stats.totalNew += record.count;
        } else {
          runningTotal -= record.count;
          stats.totalUsed += record.count;
        }
        if (record.date === today) {
          if (record.type === '新增') {
            stats.todayNew += record.count;
          } else {
            stats.todayUsed += record.count;
          }
        }
      });
      stats.stock = runningTotal;

      return { success: true, data: stats };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to fetch stats' };
    }
  });

  // POST /api/tomatoes - Create tomato record
  fastify.post('/', async (request, reply) => {
    const deviceId = request.deviceId;
    const record = request.body;

    if (!record.date || !record.type || !record.count) {
      reply.code(400);
      return { success: false, error: 'date, type, and count are required' };
    }

    const now = new Date().toISOString();
    const id = record.id || Date.now();

    try {
      run(`
        INSERT INTO tomato_records (id, device_id, date, type, count, reason, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id,
        deviceId,
        record.date,
        record.type,
        record.count,
        record.reason || '',
        now,
        now
      ]);

      const created = queryOne('SELECT * FROM tomato_records WHERE id = ?', [id]);
      return { success: true, data: formatTomato(created) };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to create tomato record' };
    }
  });

  // PUT /api/tomatoes/:id - Update tomato record
  fastify.put('/:id', async (request, reply) => {
    const { id } = request.params;
    const deviceId = request.deviceId;
    const record = request.body;

    try {
      const existing = queryOne('SELECT id FROM tomato_records WHERE id = ? AND device_id = ?', [id, deviceId]);
      if (!existing) {
        reply.code(404);
        return { success: false, error: 'Record not found' };
      }

      const now = new Date().toISOString();

      run(`
        UPDATE tomato_records SET
          date = ?,
          type = ?,
          count = ?,
          reason = ?,
          updated_at = ?
        WHERE id = ? AND device_id = ?
      `, [
        record.date,
        record.type,
        record.count,
        record.reason || '',
        now,
        id,
        deviceId
      ]);

      const updated = queryOne('SELECT * FROM tomato_records WHERE id = ?', [id]);
      return { success: true, data: formatTomato(updated) };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to update tomato record' };
    }
  });

  // DELETE /api/tomatoes/:id - Delete tomato record
  fastify.delete('/:id', async (request, reply) => {
    const { id } = request.params;
    const deviceId = request.deviceId;

    try {
      const existing = queryOne('SELECT id FROM tomato_records WHERE id = ? AND device_id = ?', [id, deviceId]);
      if (!existing) {
        reply.code(404);
        return { success: false, error: 'Record not found' };
      }

      run('DELETE FROM tomato_records WHERE id = ? AND device_id = ?', [id, deviceId]);
      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to delete tomato record' };
    }
  });

  // DELETE /api/tomatoes - Batch delete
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
        const result = run('DELETE FROM tomato_records WHERE id = ? AND device_id = ?', [id, deviceId]);
        deleted += result.changes;
      }
      return { success: true, deleted };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to delete records' };
    }
  });
}

function formatTomato(record) {
  return {
    id: record.id,
    date: record.date,
    type: record.type,
    count: record.count,
    reason: record.reason,
    createdAt: record.created_at,
    updatedAt: record.updated_at
  };
}
