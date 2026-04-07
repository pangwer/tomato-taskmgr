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

  // Validate UUID format (basic validation)
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(deviceId)) {
    reply.code(400).send({
      success: false,
      error: 'Invalid device ID format'
    });
    return;
  }

  // Attach device ID to request for use in routes
  request.deviceId = deviceId;
}
