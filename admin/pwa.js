if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw-admin.js', { scope: '/admin' }).catch(error => {
    console.warn('Could not register the admin app service worker.', error);
  });
}
