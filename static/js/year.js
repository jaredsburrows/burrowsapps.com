// Keeps the copyright year in the footer current. The year written in the HTML
// is what shows without JavaScript; this moves it forward once the calendar
// has, so no page needs a yearly edit. It never moves the year backward: a
// device whose clock has reset keeps the year the page was written with.
(() => {
  'use strict';

  const year = document.getElementById('year');
  if (!year) return;

  const written = Number(year.textContent);
  const now = new Date().getFullYear();
  // Also true when the written text is not a number.
  if (!(written >= now)) year.textContent = String(now);
})();
