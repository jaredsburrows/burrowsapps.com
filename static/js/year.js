// Updates the footer year if the page was served without the Worker, which
// normally writes it. Never moves the year back.
(() => {
  'use strict';

  const year = document.getElementById('year');
  if (!year) return;

  const written = Number(year.textContent);
  const now = new Date().getFullYear();
  // Also true when the written text is not a number.
  if (!(written >= now)) year.textContent = String(now);
})();
