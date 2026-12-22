// Runs in <head>, before the page paints, so there is no flash of the wrong theme.
// A saved choice wins; otherwise follow the device setting.
(() => {
	let theme;
	try {
		theme = localStorage.getItem('cf-theme');
	} catch {}
	if (theme !== 'light' && theme !== 'dark') {
		theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	}
	document.documentElement.setAttribute('data-bs-theme', theme);
})();
