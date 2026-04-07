/**
 * Device Authentication Middleware
 *
 * In anonymous mode, we use a device UUID for identification.
 * The device ID is passed via X-Device-Id header.
 */

export default async function authMiddleware(request, reply) {
  // Skip auth for health check
  if (request.url === '/health') {
    return;
  }

  const deviceId = request.headers['x-device-id'];

  if (!deviceId) {
    reply.code(401).send({
      success: false,
      error: 'Missing X-Device-Id header'
    });
    return;
  }

  // Validate device ID format - support both old UUID and new short format
  // UUID format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // New short format: 6-character alphanumeric (excluding I and O, e.g., A3K7M9)
  const shortIdRegex = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/i;

  if (!uuidRegex.test(deviceId) && !shortIdRegex.test(deviceId)) {
    reply.code(400).send({
      success: false,
      error: 'Invalid device ID format'
    });
    return;
  }

  // Attach device ID to request for use in routes
  request.deviceId = deviceId;
}
