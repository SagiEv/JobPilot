const cors = require('cors');

const parseAllowedOrigins = (rawOrigins = process.env.CORS_ORIGIN || '') =>
  rawOrigins
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

const createCorsMiddleware = (rawOrigins = process.env.CORS_ORIGIN || '') => {
  const allowedOrigins = parseAllowedOrigins(rawOrigins);

  return cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.length === 0) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });
};

module.exports = { createCorsMiddleware, parseAllowedOrigins };
