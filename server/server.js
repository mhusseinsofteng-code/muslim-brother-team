const express = require('express');
const path = require('path');
const crypto = require('crypto');
const session = require('express-session');

const { securityHeaders, sameOriginProtection } = require('./middleware/security');
const { requirePageAuth } = require('./middleware/auth');
const { errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth');
const publicRoutes = require('./routes/public');
const donationRoutes = require('./routes/donations');
const adminRoutes = require('./routes/admin');
const teamRoutes = require('./routes/team');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const publicDir = path.join(__dirname, '..', 'public');

if (isProduction) {
  app.set('trust proxy', 1);
}

const sessionSecret = process.env.SESSION_SECRET || (
  isProduction
    ? crypto.randomBytes(32).toString('hex')
    : 'local-development-secret-change-before-deployment'
);

if (isProduction && !process.env.SESSION_SECRET) {
  console.warn('[Security] SESSION_SECRET env var is not set; using an ephemeral random secret.');
}

app.disable('x-powered-by');
app.use(securityHeaders);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

app.use(session({
  name: 'mbt.sid',
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Protect dashboard, profile & team-only HTML skeletons before static file middleware serves them.
app.get('/donor.html', requirePageAuth());
app.get('/profile.html', requirePageAuth());
app.get('/voting.html', requirePageAuth({ teamOnly: true }));
app.get('/monthly-report.html', requirePageAuth({ teamOnly: true }));
app.get('/admin.html', requirePageAuth({ adminOnly: true }));

app.use(express.static(publicDir));

// Enforce same-origin protection on state-changing API calls.
app.use('/api', sameOriginProtection);
app.use('/api/auth', authRoutes);
app.use('/api', publicRoutes);
app.use('/api', donationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/team', teamRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Custom 404 page for unknown web routes.
app.use((req, res) => {
  res.status(404).sendFile(path.join(publicDir, '404.html'));
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
