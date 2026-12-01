(() => {
  'use strict';
  const languageKey = 'ben-chi.homepage.language';
  const themeKey = 'ben-chi.homepage.theme';
  const darkStyles = document.getElementById('dark-styles');
  const systemMedia = darkStyles.media;
  const themeMedia = { system: systemMedia, light: 'not all', dark: 'screen' };

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Still apply the choice in this tab. */ }
  }

  function savedLanguage() {
    return read(languageKey) === 'zh-CN' ? 'zh-CN' : 'en';
  }

  function savedTheme() {
    const value = read(themeKey);
    return Object.hasOwn(themeMedia, value) ? value : 'system';
  }

  // Apply saved choices in the head, before the first paint.
  document.documentElement.lang = savedLanguage();
  darkStyles.media = themeMedia[savedTheme()];

  document.addEventListener('DOMContentLoaded', () => {
    const buttons = document.querySelectorAll('[data-set-lang]');
    const selector = document.getElementById('theme');
    const title = document.querySelector('title');
    const portrait = document.querySelector('.portrait img');
    const contactLabels = document.querySelectorAll('#contact .contact-label');
    const englishTitle = title.textContent;
    const englishAlt = portrait.alt;
    const options = Array.from(selector.options, option => ({ option, english: option.textContent }));

    function applyLanguage(language) {
      document.documentElement.lang = language;
      const chinese = language === 'zh-CN';
      title.textContent = chinese ? title.dataset.zh : englishTitle;
      portrait.alt = chinese ? portrait.dataset.altZh : englishAlt;
      for (const label of contactLabels) label.parentElement.title = label.innerText;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.setLang === language));
      for (const { option, english } of options) option.textContent = chinese ? option.dataset.zh : english;
    }

    function applyTheme(theme) {
      selector.value = theme;
      darkStyles.media = themeMedia[theme];
    }

    for (const button of buttons) {
      button.addEventListener('click', () => {
        applyLanguage(button.dataset.setLang);
        save(languageKey, button.dataset.setLang);
      });
    }
    selector.addEventListener('change', () => {
      applyTheme(selector.value);
      save(themeKey, selector.value);
    });
    window.addEventListener('storage', event => {
      if (event.key === languageKey || event.key === null) applyLanguage(savedLanguage());
      if (event.key === themeKey || event.key === null) applyTheme(savedTheme());
    });

    const menus = document.querySelectorAll('.section-menu');
    function openLinkedDetail() {
      const target = document.getElementById(location.hash.slice(1));
      if (target instanceof HTMLDetailsElement) target.open = true;
    }
    document.addEventListener('click', event => {
      for (const menu of menus) {
        if (!menu.contains(event.target) || event.target.closest('nav a')) menu.open = false;
      }
      const link = event.target.closest('a[href^="#"]');
      if (link && link.hash === location.hash) openLinkedDetail();
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const menu = event.target.closest('.section-menu[open]');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
    });
    window.addEventListener('hashchange', openLinkedDetail);
    openLinkedDetail();
    applyLanguage(savedLanguage());
    applyTheme(savedTheme());
    document.getElementById('preferences').hidden = false;
  });
})();
