// Set the color scheme before the first paint, including on slow starts.
(() => {
  let choice;
  try { choice = localStorage.getItem('veloxdesk.theme'); } catch {}
  const root = document.documentElement;
  const known = choice === 'light' || choice === 'dark' || choice === 'oled';
  root.dataset.themeChoice = known ? choice : 'system';
  if (choice === 'oled') root.dataset.oled = 'true';
  root.dataset.theme = root.dataset.themeChoice === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : choice === 'oled' ? 'dark' : choice;
})();
