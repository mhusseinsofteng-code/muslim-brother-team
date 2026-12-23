document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('contactForm');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setSubmitting(form, true);

    try {
      await api('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('contactName').value.trim(),
          email: document.getElementById('contactEmail').value.trim(),
          message: document.getElementById('contactMessage').value.trim()
        })
      });
      showMessage('contactFeedback', t('contactSuccess'), 'success');
      form.reset();
    } catch (err) {
      showMessage('contactFeedback', err.message, 'error');
    } finally {
      setSubmitting(form, false);
    }
  });
});
