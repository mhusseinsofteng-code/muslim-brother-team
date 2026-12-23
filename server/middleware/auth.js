const db = require('../db');

/**
 * Loads user profile, roles, and active flag from SQLite.
 */
function getUser(userId) {
  return db.prepare(`
    SELECT u.id, u.full_name, u.email, u.is_active,
      GROUP_CONCAT(r.name, ',') AS roles
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ?
    GROUP BY u.id
  `).get(userId);
}

function isAdminUser(user) {
  return Boolean(user?.roles?.split(',').includes('admin'));
}

/**
 * Ensures the caller has a valid session AND an active account.
 * Immediately invalidates the session if an administrator deactivated the account.
 */
function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً.' });
  }

  const user = getUser(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'انتهت الجلسة. سجّل الدخول مجددًا.' });
  }

  if (!user.is_active) {
    req.session.destroy(() => {});
    return res.status(403).json({ error: 'تم إيقاف هذا الحساب. يرجى التواصل مع الإدارة.' });
  }

  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!isAdminUser(req.user)) {
    return res.status(403).json({ error: 'ليس لديك صلاحية الوصول إلى هذه الصفحة.' });
  }
  next();
}

/**
 * Protects static HTML dashboard pages so unauthenticated visitors are redirected
 * before the page skeleton is served.
 */
function requirePageAuth({ adminOnly = false } = {}) {
  return (req, res, next) => {
    if (!req.session?.userId) {
      return res.redirect('/login.html');
    }
    const user = getUser(req.session.userId);
    if (!user || !user.is_active) {
      req.session.destroy(() => {});
      return res.redirect('/login.html');
    }
    if (adminOnly && !isAdminUser(user)) {
      return res.redirect('/donor.html');
    }
    next();
  };
}

module.exports = { getUser, isAdminUser, requireAuth, requireAdmin, requirePageAuth };
