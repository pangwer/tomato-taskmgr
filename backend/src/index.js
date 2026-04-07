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

// Sync endpoint - full data sync (replace mode: local overwrites cloud)
fastify.post('/api/sync', async (request, reply) => {
  const deviceId = request.deviceId;
  const { tasks, tomatoRecords, appSettings, pomodoroSettings, achievements, weeklyReviews } = request.body;

  try {
    // REPLACE MODE: Delete all old data for this device, then insert new data
    // This ensures deleted items are removed from cloud too

    // 1. Delete old tasks and insert new ones
    run('DELETE FROM tasks WHERE device_id = ?', [deviceId]);
    if (tasks && Array.isArray(tasks)) {
      for (const task of tasks) {
        run(`
          INSERT INTO tasks (id, device_id, name, priority, type, plan_date, estimate, start_time, end_time, abandoned, note, recurring, repeat_frequency, repeat_days, cycle_end_date, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

    // 2. Delete old tomato records and insert new ones
    run('DELETE FROM tomato_records WHERE device_id = ?', [deviceId]);
    if (tomatoRecords && Array.isArray(tomatoRecords)) {
      for (const record of tomatoRecords) {
        run(`
          INSERT INTO tomato_records (id, device_id, date, type, count, reason, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          record.id, deviceId, record.date, record.type, record.count,
          record.reason || '', record.createdAt || new Date().toISOString(),
          record.updatedAt || new Date().toISOString()
        ]);
      }
    }

    // 3. Update app settings (upsert)
    if (appSettings) {
      run(`
        INSERT INTO app_settings (device_id, data, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      `, [deviceId, JSON.stringify(appSettings), new Date().toISOString()]);
    }

    // 4. Update pomodoro settings (upsert)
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

    // 5. Delete old achievements and insert new ones
    run('DELETE FROM achievements WHERE device_id = ?', [deviceId]);
    if (achievements && Array.isArray(achievements)) {
      for (const ach of achievements) {
        run(`
          INSERT INTO achievements (id, device_id, date, items, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `, [
          ach.id, deviceId, ach.date, JSON.stringify(ach.items || []),
          ach.createdAt || new Date().toISOString(),
          ach.updatedAt || new Date().toISOString()
        ]);
      }
    }

    // 6. Delete old weekly reviews and insert new ones
    run('DELETE FROM weekly_reviews WHERE device_id = ?', [deviceId]);
    if (weeklyReviews && typeof weeklyReviews === 'object') {
      for (const [weekKey, review] of Object.entries(weeklyReviews)) {
        run(`
          INSERT INTO weekly_reviews (id, device_id, week_key, highlights, next_week, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `, [
          `wr_${deviceId}_${weekKey}`, deviceId, weekKey,
          review.highlights || '', review.nextWeek || '',
          review.updatedAt || new Date().toISOString()
        ]);
      }
    }

    // Return all server data
    const serverTasks = queryAll('SELECT * FROM tasks WHERE device_id = ?', [deviceId]);
    const serverTomatoes = queryAll('SELECT * FROM tomato_records WHERE device_id = ?', [deviceId]);
    const serverSettings = queryOne('SELECT * FROM app_settings WHERE device_id = ?', [deviceId]);
    const serverPomodoro = queryOne('SELECT * FROM pomodoro_settings WHERE device_id = ?', [deviceId]);
    const serverAchievements = queryAll('SELECT * FROM achievements WHERE device_id = ?', [deviceId]);
    const serverWeeklyReviews = queryAll('SELECT * FROM weekly_reviews WHERE device_id = ?', [deviceId]);

    // Format weekly reviews to object
    const formattedWeeklyReviews = {};
    serverWeeklyReviews.forEach(r => {
      formattedWeeklyReviews[r.week_key] = {
        highlights: r.highlights,
        nextWeek: r.next_week,
        updatedAt: r.updated_at
      };
    });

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
        } : null,
        achievements: serverAchievements.map(a => ({
          id: a.id,
          date: a.date,
          items: JSON.parse(a.items || '[]'),
          createdAt: a.created_at,
          updatedAt: a.updated_at
        })),
        weeklyReviews: formattedWeeklyReviews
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
