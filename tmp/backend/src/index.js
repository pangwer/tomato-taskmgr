import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { initDatabase, queryAll, queryOne, run } from './db.js';
import tasksRouter from './routes/tasks.js';
import tomatoesRouter from './routes/tomatoes.js';
import settingsRouter from './routes/settings.js';
import authMiddleware from './middleware/auth.js';

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Initialize Fastify with logging
const fastify = Fastify({
  logger: {
    level: 'info'
  }
});

// Security headers
await fastify.register(helmet, {
  contentSecurityPolicy: false
});

// CORS configuration
await fastify.register(cors, {
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
});

// Rate limiting - 100 requests per minute per device
await fastify.register(rateLimit, {
  max: 100,
  timeWindow: '1 minute',
  keyGenerator: (request) => {
    return request.headers['x-device-id'] || request.ip;
  }
});

// Initialize database (async for sql.js)
await initDatabase();

// Health check endpoint
fastify.get('/health', async (request, reply) => {
  return { status: 'ok', timestamp: new Date().toISOString() };
});

// Register authentication middleware for all routes
fastify.addHook('preHandler', authMiddleware);

// Register routers
await fastify.register(tasksRouter, { prefix: '/api/tasks' });
await fastify.register(tomatoesRouter, { prefix: '/api/tomatoes' });
await fastify.register(settingsRouter, { prefix: '/api/settings' });

// Sync endpoint - full data sync
fastify.post('/api/sync', async (request, reply) => {
  const deviceId = request.deviceId;
  const { tasks, tomatoRecords, appSettings, pomodoroSettings } = request.body;

  try {
    // Get server timestamps for conflict resolution
    const serverTasks = queryAll('SELECT * FROM tasks WHERE device_id = ? ORDER BY updated_at DESC', [deviceId]);
    const serverTomatoes = queryAll('SELECT * FROM tomato_records WHERE device_id = ? ORDER BY updated_at DESC', [deviceId]);
    const serverSettings = queryOne('SELECT * FROM app_settings WHERE device_id = ?', [deviceId]);
    const serverPomodoro = queryOne('SELECT * FROM pomodoro_settings WHERE device_id = ?', [deviceId]);

    // Update server data - tasks
    if (tasks && Array.isArray(tasks)) {
      for (const task of tasks) {
        const existingTask = queryOne('SELECT updated_at FROM tasks WHERE id = ?', [task.id]);

        // Only update if incoming data is newer
        if (!existingTask || new Date(task.updatedAt) > new Date(existingTask.updated_at)) {
          run(`
            INSERT INTO tasks (id, device_id, name, priority, type, plan_date, estimate, start_time, end_time, abandoned, note, recurring, repeat_frequency, repeat_days, cycle_end_date, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              priority = excluded.priority,
              type = excluded.type,
              plan_date = excluded.plan_date,
              estimate = excluded.estimate,
              start_time = excluded.start_time,
              end_time = excluded.end_time,
              abandoned = excluded.abandoned,
              note = excluded.note,
              recurring = excluded.recurring,
              repeat_frequency = excluded.repeat_frequency,
              repeat_days = excluded.repeat_days,
              cycle_end_date = excluded.cycle_end_date,
              updated_at = excluded.updated_at
          `, [
            task.id, deviceId, task.name, task.priority || 3, task.type || '其他',
            task.planDate, task.estimate || 0, task.startTime || null, task.endTime || null,
            task.abandoned ? 1 : 0, task.note || '', task.recurring ? 1 : 0,
            task.repeatFrequency || '', JSON.stringify(task.repeatDays || []),
            task.cycleEndDate || null, task.createdAt || new Date().toISOString(),
            task.updatedAt || new Date().toISOString()
          ]);
        }
      }
    }

    // Update tomato records
    if (tomatoRecords && Array.isArray(tomatoRecords)) {
      for (const record of tomatoRecords) {
        const existingRecord = queryOne('SELECT updated_at FROM tomato_records WHERE id = ?', [record.id]);

        if (!existingRecord || new Date(record.updatedAt) > new Date(existingRecord.updated_at)) {
          run(`
            INSERT INTO tomato_records (id, device_id, date, type, count, reason, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              date = excluded.date,
              type = excluded.type,
              count = excluded.count,
              reason = excluded.reason,
              updated_at = excluded.updated_at
          `, [
            record.id, deviceId, record.date, record.type, record.count,
            record.reason || '', record.createdAt || new Date().toISOString(),
            record.updatedAt || new Date().toISOString()
          ]);
        }
      }
    }

    // Update app settings
    if (appSettings) {
      run(`
        INSERT INTO app_settings (device_id, data, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      `, [deviceId, JSON.stringify(appSettings), new Date().toISOString()]);
    }

    // Update pomodoro settings
    if (pomodoroSettings) {
      run(`
        INSERT INTO pomodoro_settings (device_id, work_duration, short_break, pomodoro_count, long_break, auto_break, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET
          work_duration = excluded.work_duration,
          short_break = excluded.short_break,
          pomodoro_count = excluded.pomodoro_count,
          long_break = excluded.long_break,
          auto_break = excluded.auto_break,
          updated_at = excluded.updated_at
      `, [
        deviceId,
        pomodoroSettings.workDuration || 25,
        pomodoroSettings.shortBreak || 5,
        pomodoroSettings.pomodoroCount || 4,
        pomodoroSettings.longBreak || 15,
        pomodoroSettings.autoBreak ? 1 : 0,
        new Date().toISOString()
      ]);
    }

    // Return server data
    return {
      success: true,
      syncTime: new Date().toISOString(),
      data: {
        tasks: serverTasks.map(formatTask),
        tomatoRecords: serverTomatoes.map(formatTomato),
        appSettings: serverSettings ? JSON.parse(serverSettings.data) : null,
        pomodoroSettings: serverPomodoro ? {
          workDuration: serverPomodoro.work_duration,
          shortBreak: serverPomodoro.short_break,
          pomodoroCount: serverPomodoro.pomodoro_count,
          longBreak: serverPomodoro.long_break,
          autoBreak: !!serverPomodoro.auto_break
        } : null
      }
    };
  } catch (error) {
    fastify.log.error(error);
    reply.code(500);
    return { success: false, error: 'Sync failed: ' + error.message };
  }
});

// Helper functions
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

// Error handler
fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error(error);
  reply.code(error.statusCode || 500).send({
    success: false,
    error: error.message || 'Internal server error'
  });
});

// Start server
const start = async () => {
  try {
    await fastify.listen({ port: PORT, host: HOST });
    fastify.log.info(`Server running on http://${HOST}:${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
