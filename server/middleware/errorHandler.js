/**
 * Centralized Express error handler.
 * Prevents leaking stack traces to clients while logging details server-side.
 */

function errorHandler(err, req, res, next) {
  console.error('[Server Error]', err);

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'صيغة البيانات المرسلة غير صالحة.' });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const message = status < 500 && err?.message
    ? err.message
    : 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقًا.';

  if (req.path.startsWith('/api')) {
    return res.status(status).json({ error: message });
  }

  res.status(status).send(message);
}

module.exports = { errorHandler };
