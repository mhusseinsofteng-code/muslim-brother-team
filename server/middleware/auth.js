const db = require('../db');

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

function getRolesList(user) {
  return (user?.roles || '').split(',').filter(Boolean);
}

function isAdminUser(user) {
  return getRolesList(user).includes('admin');
}

function isSupervisorOrAdmin(user) {
  const roles = getRolesList(user);
  return roles.includes('admin') || roles.includes('supervisor');
}

function isTeamStaff(user) {
  const roles = getRolesList(user);
  return roles.includes('admin') || roles.includes('supervisor') || roles.includes('team_member');
}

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

function requireSupervisor(req, res, next) {
  if (!isSupervisorOrAdmin(req.user)) {
    return res.status(403).json({ error: 'هذه الصلاحية متاحة للمشرفين والإدارة فقط.' });
  }
  next();
}

function requireTeamMember(req, res, next) {
  if (!isTeamStaff(req.user)) {
    return res.status(403).json({ error: 'هذه الصفحة متاحة لأعضاء الفريق والمشرفين فقط.' });
  }
  next();
}

function requirePageAuth({ adminOnly = false, teamOnly = false } = {}) {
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
    if (teamOnly && !isTeamStaff(user)) {
      return res.redirect('/donor.html');
    }
    next();
  };
}

module.exports = {
  getUser,
  getRolesList,
  isAdminUser,
  isSupervisorOrAdmin,
  isTeamStaff,
  requireAuth,
  requireAdmin,
  requireSupervisor,
  requireTeamMember,
  requirePageAuth
};
