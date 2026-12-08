// The authenticated Apps Script app owns all reads and writes after cutover.
// No student records or credentials are shipped with this public entry point.
(() => {
  const entry = 'https://script.google.com/a/macros/seinca.or.kr/s/AKfycbyZj_gu3INMLFrZaXypaaBmm7lkwSOL4G7db6bbi4kK5z2UGMJyYsizcVVABLMLg7AA2A/exec';
  const input = new URLSearchParams(location.search);
  const teacher = /\/teacher(?:\.html)?\/?$/.test(location.pathname);
  const view = teacher ? 'teacher' : ['main', 'teacher', 'public'].includes(input.get('view')) ? input.get('view') : 'main';
  const target = new URL(entry);
  target.searchParams.set('release', 'prepared');
  target.searchParams.set('view', view);
  if (input.has('embed')) target.searchParams.set('embed', '1');
  location.replace(target.href);
})();
