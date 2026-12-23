// Colour theme of this device: 'dark' (default) or 'light'.
// A classic script in <head>, so the page never flashes the other theme while loading.
window.PianoTheme = (() => {
  const KEY = 'piano.theme';
  const CHROME = { dark: '#091426', light: '#f3f5f9' };
  const get = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const apply = (theme) => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = CHROME[theme];
  };
  const set = (theme) => {
    if (!Object.hasOwn(CHROME, theme)) return;
    localStorage.setItem(KEY, theme);
    apply(theme);
    window.dispatchEvent(new Event('piano:theme-changed'));
  };
  apply(localStorage.getItem(KEY) === 'light' ? 'light' : 'dark');
  // Another tab of this browser changed it.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    apply(e.newValue === 'light' ? 'light' : 'dark');
    window.dispatchEvent(new Event('piano:theme-changed'));
  });
  return { get, set };
})();
