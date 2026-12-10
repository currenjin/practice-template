const key = 'practice-room:language';
let language = 'ko';
try { if (localStorage.getItem(key) === 'en') language = 'en'; } catch {}
export const ui = (ko, en) => language === 'en' ? en : ko;

export function bindLanguage(pageTitle, update = () => {}) {
 const select = document.getElementById('language');
 const apply = () => {
  document.documentElement.lang = language;
  document.title = pageTitle();
  select.value = language;
  select.setAttribute('aria-label', ui('언어', 'Language'));
  for (const el of document.querySelectorAll('[data-en], [data-en-label], [data-en-placeholder]')) {
   if (el.dataset.en !== undefined) el.textContent = ui(el.dataset.ko, el.dataset.en);
   if (el.dataset.enLabel !== undefined) el.setAttribute('aria-label', ui(el.dataset.koLabel, el.dataset.enLabel));
   if (el.dataset.enPlaceholder !== undefined) el.setAttribute('placeholder', ui(el.dataset.koPlaceholder, el.dataset.enPlaceholder));
  }
 };
 select.addEventListener('change', () => {
  language = select.value === 'en' ? 'en' : 'ko';
  try { localStorage.setItem(key, language); } catch {}
  apply();
  update();
 });
 apply();
}
