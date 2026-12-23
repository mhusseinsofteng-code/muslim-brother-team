function buildForwardQuery() {
  const params = new URLSearchParams(location.search);
  const next = new URLSearchParams();
  if (params.get('campaign')) next.set('campaign', params.get('campaign'));
  if (params.get('amount')) next.set('amount', params.get('amount'));
  const qs = next.toString();
  return qs ? `?${qs}` : '';
}

document.addEventListener('DOMContentLoaded', async () => {
  const forwardQuery = buildForwardQuery();

  // If the user is already signed in, redirect straight to their portal so they are never asked to sign in again.
  if (typeof window.getSessionUser === 'function') {
    const existing = await window.getSessionUser();
    if (existing) {
      const isAdmin = (existing.roles || '').split(',').includes('admin');
      location.replace(isAdmin ? '/admin.html' : ('/donor.html' + forwardQuery));
      return;
    }
  }

  const registerLink = document.querySelector('a[href="/register.html"]');
  if (forwardQuery && registerLink) {
    registerLink.href = '/register.html' + forwardQuery;
  }

  const register = document.getElementById('registerForm');
  const login = document.getElementById('loginForm');

  if (register) {
    register.addEventListener('submit', async (e) => {
      e.preventDefault();
      setSubmitting(register, true);
      try {
        await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            fullName: document.getElementById('fullName').value.trim(),
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
          })
        });
        location.href = '/donor.html' + forwardQuery;
      } catch (err) {
        showMessage('message', err.message, 'error');
        setSubmitting(register, false);
      }
    });
  }

  if (login) {
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      setSubmitting(login, true);
      try {
        const result = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
          })
        });
        location.href = result.user.roles?.split(',').includes('admin')
          ? '/admin.html'
          : ('/donor.html' + forwardQuery);
      } catch (err) {
        showMessage('message', err.message, 'error');
        setSubmitting(login, false);
      }
    });
  }
});
