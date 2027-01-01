const express = require('express');
const compression = require('compression');
require('dotenv').config();
const { createCorsMiddleware } = require('./middleware/cors');
const { errorHandler } = require('./middleware/error');

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST;

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Middleware
app.use(createCorsMiddleware());
app.use(compression({
  filter: (req, res) => {
    const contentType = String(res.getHeader('Content-Type') || '');
    if (contentType.includes('text/event-stream') || contentType.includes('application/x-ndjson')) {
      return false;
    }
    return compression.filter(req, res);
  },
}));
// Tighter global body limit; larger payloads allowed only on CV / bulk / tailor routes
const largeJsonParser = express.json({ limit: '25mb' });
app.use(['/api/cv', '/api/tailor', '/api/applications', '/api/contacts', '/api/profile'], largeJsonParser);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));

// Optional planned maintenance gate (enable via MAINTENANCE_MODE=true)
app.use((req, res, next) => {
  if (String(process.env.MAINTENANCE_MODE || '').toLowerCase() === 'true') {
    const payload = {
      status: 'maintenance',
      maintenance: true,
      message:
        process.env.MAINTENANCE_MESSAGE ||
        'JobPilot is undergoing scheduled maintenance. Please check back shortly.',
    };
    if (process.env.MAINTENANCE_ETA) {
      payload.eta = process.env.MAINTENANCE_ETA;
    }
    return res.status(503).set('Retry-After', '60').json(payload);
  }
  return next();
});

// --- Import Routes ---
const userRoutes = require('./routes/user.routes.js');
const profileRoutes = require('./routes/profile.routes');
const applicationRoutes = require('./routes/applications.routes');
const contactRoutes = require('./routes/contacts.routes');
const experienceRoutes = require('./routes/experience.routes');
const interviewRoutes = require('./routes/interviews.routes');
const searchRoutes = require('./routes/searchSettings.routes');
const skillRoutes = require('./routes/skills.routes');
const cvRoutes = require('./routes/cv.routes');
const csvRoutes = require('./routes/csv.routes');
const settingsRoutes = require('./routes/settings.routes');
const tailorRoutes = require('./routes/tailor.routes');
const messagesRoutes = require('./routes/messages.routes');
const eventsRoutes = require('./routes/events.routes');
const { startMailPolling } = require('./cron/mailPollCron');
const notificationsRoutes = require('./routes/notifications.routes');
const rssRoutes = require('./routes/rss.routes');
const { startRssPolling } = require('./cron/rssPollCron');
const { startSearchScrapeCron } = require('./cron/searchScrapeCron');
const rolesRoutes = require('./routes/roles.routes');
const exportRoutes = require('./routes/export.routes');
const reconRoutes = require('./routes/recon.routes');
const { startReconCatalogCron } = require('./cron/reconCatalogCron');

// --- Mount Routes ---
app.use('/auth', userRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/experience', experienceRoutes);
app.use('/api/interviews', interviewRoutes);
app.use('/api/search-settings', searchRoutes);
app.use('/api/skills', skillRoutes);
app.use('/api/cv', cvRoutes);
app.use('/api/csv', csvRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/tailor', tailorRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/rss-feeds', rssRoutes);
app.use('/api/roles-bank', rolesRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/recon', reconRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Centralized error handling
app.use(errorHandler);

if (process.env.NODE_ENV !== 'test') {
  const cronsDisabled = String(process.env.DISABLE_CRONS || '').toLowerCase() === 'true';
  const onListen = () => {
    console.log(`🚀 JobPilot API running on http://${HOST || 'localhost'}:${PORT}`);
    if (cronsDisabled) {
      console.log('⏸️  Background cron workers disabled (DISABLE_CRONS=true)');
    } else {
      startMailPolling();
      startRssPolling();
      startSearchScrapeCron();
      startReconCatalogCron();
    }
  };
  if (HOST) {
    app.listen(PORT, HOST, onListen);
  } else {
    app.listen(PORT, onListen);
  }
}

module.exports = app;