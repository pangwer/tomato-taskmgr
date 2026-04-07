import { queryAll, queryOne, run } from '../db.js';

export default async function settingsRouter(fastify, options) {

  // GET /api/settings - Get all settings for device
  fastify.get('/', async (request, reply) => {
    const deviceId = request.deviceId;

    try {
      const appSettings = queryOne('SELECT * FROM app_settings WHERE device_id = ?', [deviceId]);
      const pomodoroSettings = queryOne('SELECT * FROM pomodoro_settings WHERE device_id = ?', [deviceId]);

      return {
        success: true,
        data: {
          appSettings: appSettings ? JSON.parse(appSettings.data) : null,
          pomodoroSettings: pomodoroSettings ? {
            workDuration: pomodoroSettings.work_duration,
            shortBreak: pomodoroSettings.short_break,
            pomodoroCount: pomodoroSettings.pomodoro_count,
            longBreak: pomodoroSettings.long_break,
            autoBreak: !!pomodoroSettings.auto_break
          } : null
        }
      };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to fetch settings' };
    }
  });

  // PUT /api/settings/app - Update app settings
  fastify.put('/app', async (request, reply) => {
    const deviceId = request.deviceId;
    const settings = request.body;

    try {
      const now = new Date().toISOString();

      run(`
        INSERT INTO app_settings (device_id, data, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET
          data = excluded.data,
          updated_at = excluded.updated_at
      `, [deviceId, JSON.stringify(settings), now]);

      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to update app settings' };
    }
  });

  // PUT /api/settings/pomodoro - Update pomodoro settings
  fastify.put('/pomodoro', async (request, reply) => {
    const deviceId = request.deviceId;
    const settings = request.body;

    try {
      const now = new Date().toISOString();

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
        settings.workDuration || 25,
        settings.shortBreak || 5,
        settings.pomodoroCount || 4,
        settings.longBreak || 15,
        settings.autoBreak ? 1 : 0,
        now
      ]);

      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to update pomodoro settings' };
    }
  });

  // DELETE /api/settings - Delete all settings (use with caution!)
  fastify.delete('/', async (request, reply) => {
    const deviceId = request.deviceId;
    const { confirm } = request.body || {};

    if (!confirm) {
      reply.code(400);
      return { success: false, error: 'Confirmation required' };
    }

    try {
      run('DELETE FROM app_settings WHERE device_id = ?', [deviceId]);
      run('DELETE FROM pomodoro_settings WHERE device_id = ?', [deviceId]);
      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      reply.code(500);
      return { success: false, error: 'Failed to delete settings' };
    }
  });
}
