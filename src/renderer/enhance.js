'use strict';
/*
 * StreamLite v2.3 — "Best of both" enhancements.
 * Loaded after app.js (shares its top-level bindings: $, el, prefs, savePrefs, toast, api, ...).
 * Ideas adapted from Streambert: full i18n, spatial gamepad/D-Pad navigation, appearance
 * options (font size, compact, reduced motion), search history, notifications, shortcuts
 * overlay, crash guard and diagnostics.
 */
(() => {
  /* ------------------------------------------------------------------ *
   * 0. New pref defaults
   * ------------------------------------------------------------------ */
  const DEFAULTS = {
    compact: false,
    reduceMotion: false,
    notifyDownload: true,
    arrowNav: false,
    upNextSecs: 30,
    heroRotate: true,
    startPage: 'home',
    homeRowOrder: [],
    homeRowHidden: []
  };
  for (const [k, v] of Object.entries(DEFAULTS)) if (prefs[k] === undefined) prefs[k] = v;

  const isAndroid = /Android/i.test(navigator.userAgent);

  /* ------------------------------------------------------------------ *
   * 1. Full UI translation (gettext-style: English source text -> target)
   *    A MutationObserver translates text/placeholder/title/aria-label
   *    for anything rendered later, so app.js needs no changes.
   * ------------------------------------------------------------------ */
  const TR = {
    uz: {
      'Home': 'Bosh sahifa', 'Movies': 'Filmlar', 'Series': 'Seriallar', 'Library': 'Kutubxona',
      'Calendar': 'Taqvim', 'History': 'Tarix', 'Live TV': 'Jonli TV', 'Torrents': 'Torrentlar', 'Settings': 'Sozlamalar',
      'Search': 'Qidirish', 'Back': 'Orqaga', 'Cancel': 'Bekor qilish', 'Done': 'Tayyor', 'Close': 'Yopish',
      'Clear': 'Tozalash', 'Change': 'O\'zgartirish', 'Refresh': 'Yangilash', 'Show': 'Ko\'rsatish', 'Hide': 'Yashirish',
      'Continue watching': 'Davom ettirish', 'My Watchlist': 'Mening ro\'yxatim', 'See All >': 'Hammasi >',
      'Popular - Movies': 'Mashhur filmlar', 'Popular - Series': 'Mashhur seriallar',
      'Anime & Animated Series': 'Anime va animatsion seriallar', 'Cartoons & Animation (Multfilm)': 'Multfilmlar',
      'Horror': 'Qo\'rqinchli', 'Action & Adventure': 'Jangari va sarguzasht', 'Sci-Fi & Fantasy': 'Fantastika',
      'Thriller & Mystery': 'Triller va sir', 'Comedy': 'Komediya', 'Top Rated - Series': 'Eng yuqori baholangan seriallar',
      'FEATURED': 'TAVSIYA', 'Choose Stream': 'Oqimni tanlash', 'Watchlist': 'Ro\'yxat', 'Add to Watchlist': 'Ro\'yxatga qo\'shish',
      'Remove from Watchlist': 'Ro\'yxatdan olib tashlash', 'Trailer': 'Treyler',
      'My Library & Watchlist': 'Mening kutubxonam', 'Clear History': 'Tarixni tozalash', 'Scan Folder': 'Papkani skanerlash',
      'Load Channels': 'Kanallarni yuklash', 'Movie': 'Film',
      'Your watchlist is empty. Open any movie or series and click "Add to Watchlist" to save it here.': 'Ro\'yxatingiz bo\'sh. Istalgan film yoki serialni oching va "Ro\'yxatga qo\'shish" tugmasini bosing.',
      'No watched movies or series yet. Start watching something to track your progress here.': 'Hali hech narsa ko\'rilmagan. Biror narsani ko\'rishni boshlang, jarayon shu yerda saqlanadi.',
      'Search for any movie, series, anime, or paste a magnet link above.': 'Istalgan film, serial, anime qidiring yoki yuqoriga magnet havola qo\'ying.',
      'Paste an M3U/M3U8 playlist URL above to watch live channels.': 'Jonli kanallarni ko\'rish uchun yuqoriga M3U/M3U8 havolasini qo\'ying.',
      'PREFERENCES': 'SOZLAMALAR', 'THIS DEVICE': 'QURILMA', 'HELP': 'YORDAM', 'Interface': 'Interfeys',
      'Player & Subtitles': 'Pleyer va subtitrlar', 'Playback & App': 'Ijro va ilova', 'Integrations (Debrid)': 'Integratsiyalar (Debrid)',
      'Shortcuts': 'Tezkor tugmalar', 'Theme': 'Mavzu', 'Accent Color': 'Asosiy rang', 'UI Language': 'Interfeys tili',
      'Interface Zoom': 'Interfeys masshtabi', 'Dark (Default)': 'Qorong\'i (standart)', 'AMOLED Black': 'AMOLED qora',
      'Mocha Warm': 'Iliq mokko', 'Slate Cool': 'Sovuq kulrang', 'Netflix Red': 'Qizil', 'Ocean Blue': 'Ko\'k',
      'Cyber Violet': 'Binafsha', 'Emerald Green': 'Yashil', 'Amber Gold': 'Oltin', 'Neon Pink': 'Pushti',
      'Play / Pause': 'Ijro / Pauza', 'Seek Forward / Backward': 'Oldinga / orqaga surish', 'Adjust Volume': 'Ovozni sozlash',
      'Toggle Mute': 'Ovozni o\'chirish', 'Toggle Picture-in-Picture': 'Rasm ichida rasm', 'Toggle Subtitles Menu': 'Subtitr menyusi',
      'Adjust Subtitles Size': 'Subtitr o\'lchami', 'Adjust Subtitles Delay': 'Subtitr kechikishi', 'Adjust Playback Speed': 'Tezlikni sozlash',
      'Toggle Statistics / Quality Info': 'Statistika', 'Cycle Aspect Ratio': 'Ekran nisbati', 'Toggle Fullscreen': 'To\'liq ekran',
      'Exit Fullscreen / Go Back': 'Chiqish / orqaga',
      'Up Next': 'Keyingisi', 'Play Now': 'Hozir ijro etish', 'Download Update': 'Yangilanishni yuklash', 'Dismiss': 'Yopish',
      'Check for Updates': 'Yangilanishni tekshirish', 'Export JSON': 'JSON eksport', 'Import JSON': 'JSON import',
      'Connecting to peers…': 'Ulanmoqda…', 'Search Online': 'Onlayn qidirish', 'Download this video': 'Videoni yuklab olish',
      'Captions & Subtitles': 'Subtitrlar', 'Watch Party': 'Birgalikda ko\'rish', 'Join': 'Qo\'shilish', 'Send': 'Yuborish',
      'Home layout': 'Bosh sahifa tartibi', 'Appearance': 'Ko\'rinish', 'Font size': 'Shrift o\'lchami', 'Compact layout': 'Ixcham tartib',
      'Reduce animations': 'Animatsiyalarni kamaytirish', 'Start page': 'Boshlang\'ich sahifa', 'Rotate featured banner': 'Tavsiya bannerini almashtirish',
      'Download notifications': 'Yuklash bildirishnomalari', 'Arrow-key navigation (TV mode)': 'Strelka bilan navigatsiya (TV rejimi)',
      'Up Next countdown': '«Keyingisi» hisoblagichi', 'Search history': 'Qidiruv tarixi', 'Copy diagnostics': 'Diagnostikani nusxalash',
      'Show / hide and reorder the rows on your home screen.': 'Bosh sahifadagi qatorlarni yashiring yoki tartiblang.',
      'Reset layout': 'Tartibni tiklash', 'Move up': 'Yuqoriga', 'Move down': 'Pastga',
      'Keyboard shortcuts': 'Tezkor tugmalar', 'Something went wrong': 'Nimadir xato ketdi', 'Reload': 'Qayta yuklash',
      'Download complete': 'Yuklab olish tugadi', 'Diagnostics copied.': 'Diagnostika nusxalandi.', 'Search history cleared.': 'Qidiruv tarixi tozalandi.',
      'Default': 'Standart', 'Small': 'Kichik', 'Large': 'Katta', 'Extra large': 'Juda katta'
    },
    ru: {
      'Home': 'Главная', 'Movies': 'Фильмы', 'Series': 'Сериалы', 'Library': 'Избранное', 'Calendar': 'Календарь',
      'History': 'История', 'Live TV': 'ТВ', 'Torrents': 'Торренты', 'Settings': 'Настройки', 'Search': 'Поиск',
      'Back': 'Назад', 'Cancel': 'Отмена', 'Done': 'Готово', 'Close': 'Закрыть', 'Clear': 'Очистить', 'Change': 'Изменить',
      'Refresh': 'Обновить', 'Show': 'Показать', 'Hide': 'Скрыть',
      'Continue watching': 'Продолжить просмотр', 'My Watchlist': 'Мой список', 'See All >': 'Все >',
      'Popular - Movies': 'Популярные фильмы', 'Popular - Series': 'Популярные сериалы',
      'Anime & Animated Series': 'Аниме и мультсериалы', 'Cartoons & Animation (Multfilm)': 'Мультфильмы',
      'Horror': 'Ужасы', 'Action & Adventure': 'Боевики и приключения', 'Sci-Fi & Fantasy': 'Фантастика',
      'Thriller & Mystery': 'Триллеры и детективы', 'Comedy': 'Комедии', 'Top Rated - Series': 'Лучшие сериалы',
      'FEATURED': 'РЕКОМЕНДУЕМ', 'Choose Stream': 'Выбрать поток', 'Watchlist': 'Список', 'Add to Watchlist': 'В список',
      'Remove from Watchlist': 'Убрать из списка', 'Trailer': 'Трейлер',
      'My Library & Watchlist': 'Моя библиотека', 'Clear History': 'Очистить историю', 'Scan Folder': 'Сканировать папку',
      'Load Channels': 'Загрузить каналы', 'Movie': 'Фильм',
      'Your watchlist is empty. Open any movie or series and click "Add to Watchlist" to save it here.': 'Список пуст. Откройте фильм или сериал и нажмите «В список».',
      'No watched movies or series yet. Start watching something to track your progress here.': 'Пока ничего не просмотрено. Начните смотреть, и прогресс появится здесь.',
      'Search for any movie, series, anime, or paste a magnet link above.': 'Ищите фильмы, сериалы, аниме или вставьте magnet-ссылку выше.',
      'Paste an M3U/M3U8 playlist URL above to watch live channels.': 'Вставьте ссылку на плейлист M3U/M3U8, чтобы смотреть ТВ.',
      'PREFERENCES': 'ПАРАМЕТРЫ', 'THIS DEVICE': 'УСТРОЙСТВО', 'HELP': 'ПОМОЩЬ', 'Interface': 'Интерфейс',
      'Player & Subtitles': 'Плеер и субтитры', 'Playback & App': 'Воспроизведение и приложение', 'Integrations (Debrid)': 'Интеграции (Debrid)',
      'Shortcuts': 'Горячие клавиши', 'Theme': 'Тема', 'Accent Color': 'Акцентный цвет', 'UI Language': 'Язык интерфейса',
      'Interface Zoom': 'Масштаб интерфейса', 'Dark (Default)': 'Тёмная (по умолчанию)', 'AMOLED Black': 'AMOLED чёрная',
      'Mocha Warm': 'Тёплая мокко', 'Slate Cool': 'Холодная сланцевая', 'Netflix Red': 'Красный', 'Ocean Blue': 'Синий',
      'Cyber Violet': 'Фиолетовый', 'Emerald Green': 'Зелёный', 'Amber Gold': 'Янтарный', 'Neon Pink': 'Розовый',
      'Play / Pause': 'Воспроизведение / Пауза', 'Seek Forward / Backward': 'Перемотка вперёд / назад', 'Adjust Volume': 'Громкость',
      'Toggle Mute': 'Без звука', 'Toggle Picture-in-Picture': 'Картинка в картинке', 'Toggle Subtitles Menu': 'Меню субтитров',
      'Adjust Subtitles Size': 'Размер субтитров', 'Adjust Subtitles Delay': 'Задержка субтитров', 'Adjust Playback Speed': 'Скорость',
      'Toggle Statistics / Quality Info': 'Статистика', 'Cycle Aspect Ratio': 'Соотношение сторон', 'Toggle Fullscreen': 'Полный экран',
      'Exit Fullscreen / Go Back': 'Выход / назад',
      'Up Next': 'Далее', 'Play Now': 'Смотреть сейчас', 'Download Update': 'Скачать обновление', 'Dismiss': 'Скрыть',
      'Check for Updates': 'Проверить обновления', 'Export JSON': 'Экспорт JSON', 'Import JSON': 'Импорт JSON',
      'Connecting to peers…': 'Подключение к пирам…', 'Search Online': 'Искать онлайн', 'Download this video': 'Скачать видео',
      'Captions & Subtitles': 'Субтитры', 'Watch Party': 'Совместный просмотр', 'Join': 'Войти', 'Send': 'Отправить',
      'Home layout': 'Главный экран', 'Appearance': 'Внешний вид', 'Font size': 'Размер шрифта', 'Compact layout': 'Компактный вид',
      'Reduce animations': 'Меньше анимаций', 'Start page': 'Стартовая страница', 'Rotate featured banner': 'Сменять рекомендуемый баннер',
      'Download notifications': 'Уведомления о загрузке', 'Arrow-key navigation (TV mode)': 'Навигация стрелками (ТВ-режим)',
      'Up Next countdown': 'Таймер «Далее»', 'Search history': 'История поиска', 'Copy diagnostics': 'Копировать диагностику',
      'Show / hide and reorder the rows on your home screen.': 'Скрывайте и переставляйте ряды на главном экране.',
      'Reset layout': 'Сбросить', 'Move up': 'Выше', 'Move down': 'Ниже',
      'Keyboard shortcuts': 'Горячие клавиши', 'Something went wrong': 'Что-то пошло не так', 'Reload': 'Перезагрузить',
      'Download complete': 'Загрузка завершена', 'Diagnostics copied.': 'Диагностика скопирована.', 'Search history cleared.': 'История поиска очищена.',
      'Default': 'По умолчанию', 'Small': 'Маленький', 'Large': 'Крупный', 'Extra large': 'Очень крупный'
    },
    de: {
      'Home': 'Start', 'Movies': 'Filme', 'Series': 'Serien', 'Library': 'Bibliothek', 'Calendar': 'Kalender',
      'History': 'Verlauf', 'Live TV': 'Live-TV', 'Torrents': 'Torrents', 'Settings': 'Einstellungen', 'Search': 'Suchen',
      'Back': 'Zurück', 'Cancel': 'Abbrechen', 'Done': 'Fertig', 'Close': 'Schließen', 'Clear': 'Leeren', 'Change': 'Ändern',
      'Refresh': 'Aktualisieren', 'Show': 'Anzeigen', 'Hide': 'Ausblenden',
      'Continue watching': 'Weiterschauen', 'My Watchlist': 'Meine Merkliste', 'See All >': 'Alle >',
      'Popular - Movies': 'Beliebte Filme', 'Popular - Series': 'Beliebte Serien',
      'Anime & Animated Series': 'Anime & Zeichentrickserien', 'Cartoons & Animation (Multfilm)': 'Zeichentrickfilme',
      'Horror': 'Horror', 'Action & Adventure': 'Action & Abenteuer', 'Sci-Fi & Fantasy': 'Sci-Fi & Fantasy',
      'Thriller & Mystery': 'Thriller & Krimi', 'Comedy': 'Komödie', 'Top Rated - Series': 'Bestbewertete Serien',
      'FEATURED': 'EMPFOHLEN', 'Choose Stream': 'Stream wählen', 'Watchlist': 'Merkliste', 'Add to Watchlist': 'Zur Merkliste',
      'Remove from Watchlist': 'Von Merkliste entfernen', 'Trailer': 'Trailer',
      'My Library & Watchlist': 'Meine Bibliothek', 'Clear History': 'Verlauf löschen', 'Scan Folder': 'Ordner scannen',
      'Load Channels': 'Kanäle laden', 'Movie': 'Film',
      'Interface': 'Oberfläche', 'Player & Subtitles': 'Player & Untertitel', 'Playback & App': 'Wiedergabe & App',
      'Shortcuts': 'Tastenkürzel', 'Theme': 'Design', 'Accent Color': 'Akzentfarbe', 'UI Language': 'Sprache',
      'Interface Zoom': 'Oberflächen-Zoom', 'PREFERENCES': 'EINSTELLUNGEN', 'THIS DEVICE': 'DIESES GERÄT', 'HELP': 'HILFE',
      'Up Next': 'Als Nächstes', 'Play Now': 'Jetzt abspielen', 'Check for Updates': 'Nach Updates suchen',
      'Captions & Subtitles': 'Untertitel', 'Watch Party': 'Watch Party', 'Join': 'Beitreten', 'Send': 'Senden',
      'Home layout': 'Startseite', 'Appearance': 'Darstellung', 'Font size': 'Schriftgröße', 'Compact layout': 'Kompaktes Layout',
      'Reduce animations': 'Animationen reduzieren', 'Start page': 'Startseite beim Öffnen', 'Rotate featured banner': 'Empfehlungsbanner wechseln',
      'Download notifications': 'Download-Benachrichtigungen', 'Arrow-key navigation (TV mode)': 'Pfeiltasten-Navigation (TV-Modus)',
      'Up Next countdown': '„Als Nächstes“-Countdown', 'Search history': 'Suchverlauf', 'Copy diagnostics': 'Diagnose kopieren',
      'Show / hide and reorder the rows on your home screen.': 'Zeilen der Startseite ein-/ausblenden und sortieren.',
      'Reset layout': 'Zurücksetzen', 'Move up': 'Nach oben', 'Move down': 'Nach unten',
      'Keyboard shortcuts': 'Tastenkürzel', 'Something went wrong': 'Etwas ist schiefgelaufen', 'Reload': 'Neu laden',
      'Download complete': 'Download abgeschlossen', 'Diagnostics copied.': 'Diagnose kopiert.', 'Search history cleared.': 'Suchverlauf gelöscht.',
      'Default': 'Standard', 'Small': 'Klein', 'Large': 'Groß', 'Extra large': 'Sehr groß'
    },
    es: {
      'Home': 'Inicio', 'Movies': 'Películas', 'Series': 'Series', 'Library': 'Biblioteca', 'Calendar': 'Calendario',
      'History': 'Historial', 'Live TV': 'TV en vivo', 'Torrents': 'Torrents', 'Settings': 'Ajustes', 'Search': 'Buscar',
      'Back': 'Atrás', 'Cancel': 'Cancelar', 'Done': 'Listo', 'Close': 'Cerrar', 'Clear': 'Borrar', 'Change': 'Cambiar',
      'Refresh': 'Actualizar', 'Show': 'Mostrar', 'Hide': 'Ocultar',
      'Continue watching': 'Seguir viendo', 'My Watchlist': 'Mi lista', 'See All >': 'Ver todo >',
      'Popular - Movies': 'Películas populares', 'Popular - Series': 'Series populares',
      'Anime & Animated Series': 'Anime y series animadas', 'Cartoons & Animation (Multfilm)': 'Dibujos animados',
      'Horror': 'Terror', 'Action & Adventure': 'Acción y aventura', 'Sci-Fi & Fantasy': 'Ciencia ficción y fantasía',
      'Thriller & Mystery': 'Suspense y misterio', 'Comedy': 'Comedia', 'Top Rated - Series': 'Series mejor valoradas',
      'FEATURED': 'DESTACADO', 'Choose Stream': 'Elegir stream', 'Watchlist': 'Mi lista', 'Add to Watchlist': 'Añadir a mi lista',
      'Remove from Watchlist': 'Quitar de mi lista', 'Trailer': 'Tráiler',
      'My Library & Watchlist': 'Mi biblioteca', 'Clear History': 'Borrar historial', 'Scan Folder': 'Escanear carpeta',
      'Load Channels': 'Cargar canales', 'Movie': 'Película',
      'Interface': 'Interfaz', 'Player & Subtitles': 'Reproductor y subtítulos', 'Playback & App': 'Reproducción y app',
      'Shortcuts': 'Atajos', 'Theme': 'Tema', 'Accent Color': 'Color de acento', 'UI Language': 'Idioma',
      'Interface Zoom': 'Zoom de la interfaz', 'PREFERENCES': 'PREFERENCIAS', 'THIS DEVICE': 'ESTE DISPOSITIVO', 'HELP': 'AYUDA',
      'Up Next': 'A continuación', 'Play Now': 'Reproducir ya', 'Check for Updates': 'Buscar actualizaciones',
      'Captions & Subtitles': 'Subtítulos', 'Watch Party': 'Ver juntos', 'Join': 'Unirse', 'Send': 'Enviar',
      'Home layout': 'Pantalla de inicio', 'Appearance': 'Apariencia', 'Font size': 'Tamaño de fuente', 'Compact layout': 'Diseño compacto',
      'Reduce animations': 'Reducir animaciones', 'Start page': 'Página de inicio', 'Rotate featured banner': 'Rotar banner destacado',
      'Download notifications': 'Avisos de descarga', 'Arrow-key navigation (TV mode)': 'Navegación con flechas (modo TV)',
      'Up Next countdown': 'Cuenta atrás «A continuación»', 'Search history': 'Historial de búsqueda', 'Copy diagnostics': 'Copiar diagnóstico',
      'Show / hide and reorder the rows on your home screen.': 'Muestra, oculta y reordena las filas de inicio.',
      'Reset layout': 'Restablecer', 'Move up': 'Subir', 'Move down': 'Bajar',
      'Keyboard shortcuts': 'Atajos de teclado', 'Something went wrong': 'Algo salió mal', 'Reload': 'Recargar',
      'Download complete': 'Descarga completada', 'Diagnostics copied.': 'Diagnóstico copiado.', 'Search history cleared.': 'Historial borrado.',
      'Default': 'Predeterminado', 'Small': 'Pequeño', 'Large': 'Grande', 'Extra large': 'Muy grande'
    }
  };

  // nav/search strings that app.js already localises for en/uz/ru; add de/es so they follow too
  if (typeof I18N !== 'undefined') {
    I18N.de = { home: 'Start', movies: 'Filme', series: 'Serien', library: 'Bibliothek', calendar: 'Kalender', history: 'Verlauf', iptv: 'Live-TV', search: 'Torrents', settings: 'Einstellungen', searchBtn: 'Suchen', ph: 'Filme, Serien, Anime suchen oder Magnet-Link einfügen...' };
    I18N.es = { home: 'Inicio', movies: 'Películas', series: 'Series', library: 'Biblioteca', calendar: 'Calendario', history: 'Historial', iptv: 'TV en vivo', search: 'Torrents', settings: 'Ajustes', searchBtn: 'Buscar', ph: 'Busca películas, series, anime o pega un enlace magnet...' };
  }

  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const origText = new WeakMap(); // Text node -> {src: English, shown: last text we wrote}
  const origAttr = new WeakMap(); // Element -> {attr: original English}
  let lang = 'en';
  let observer = null;

  const dict = () => TR[lang] || null;
  // Translate an English string for dynamic use (toasts etc.)
  window.tr = (s) => (dict() && dict()[s]) || s;

  function translateText(node) {
    const raw = node.nodeValue;
    const trimmed = raw && raw.trim();
    if (!trimmed) return;
    let rec = origText.get(node);
    // app code wrote new text after our last pass -> treat it as a new English source
    if (!rec || trimmed !== rec.shown) {
      rec = { src: trimmed, shown: trimmed };
      origText.set(node, rec);
    }
    const d = dict();
    const out = d && d[rec.src] ? d[rec.src] : rec.src;
    if (out !== trimmed) node.nodeValue = raw.replace(trimmed, out);
    rec.shown = out;
  }

  function translateAttrs(elm) {
    if (!elm.hasAttribute) return;
    const d = dict();
    let store = origAttr.get(elm);
    for (const a of ATTRS) {
      if (!elm.hasAttribute(a)) continue;
      const cur = elm.getAttribute(a);
      if (!store) { store = {}; origAttr.set(elm, store); }
      let rec = store[a];
      if (!rec || cur !== rec.shown) { rec = { src: cur, shown: cur }; store[a] = rec; }
      const out = d && d[rec.src] ? d[rec.src] : rec.src;
      if (out !== cur) elm.setAttribute(a, out);
      rec.shown = out;
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1) return;
    if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE' || root.tagName === 'TEXTAREA') return;
    translateAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = tw.nextNode();
    while (n) {
      if (n.nodeType === 3) translateText(n);
      else if (n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') translateAttrs(n);
      n = tw.nextNode();
    }
  }

  function applyLang() {
    lang = prefs.uiLang || 'en';
    document.documentElement.lang = lang;
    if (observer) observer.disconnect();
    walk(document.body);
    startObserver();
  }

  function startObserver() {
    if (!observer) {
      observer = new MutationObserver((muts) => {
        observer.disconnect();
        try {
          for (const m of muts) {
            if (m.type === 'characterData') translateText(m.target);
            else if (m.type === 'attributes') translateAttrs(m.target);
            else m.addedNodes.forEach(walk);
          }
        } finally {
          startObserver();
        }
      });
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  /* ------------------------------------------------------------------ *
   * 2. Appearance: compact layout, reduced motion, start page
   * ------------------------------------------------------------------ */
  function applyExtraAppearance() {
    document.body.classList.toggle('compact', !!prefs.compact);
    document.body.classList.toggle('reduce-motion', !!prefs.reduceMotion);
  }

  /* ------------------------------------------------------------------ *
   * 3. Settings UI injected into "Interface" and "Playback & App"
   * ------------------------------------------------------------------ */
  function row(labelText, control) {
    const r = el('div', 'srow');
    r.append(el('span', null, labelText), control);
    return r;
  }
  function select(id, options, value, onChange) {
    const s = document.createElement('select');
    s.id = id;
    options.forEach(([val, label]) => {
      const o = document.createElement('option');
      o.value = val; o.textContent = label;
      s.append(o);
    });
    s.value = String(value);
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }
  function checkbox(id, checked, onChange) {
    const c = document.createElement('input');
    c.type = 'checkbox'; c.id = id; c.checked = !!checked;
    c.addEventListener('change', () => onChange(c.checked));
    return c;
  }

  function buildSettings() {
    const iface = $('#ssec-interface');
    if (iface && !$('#extraAppearanceCard')) {
      const h = el('h1', null, 'Appearance');
      h.style.marginTop = '22px';
      const card = el('div', 'scard');
      card.id = 'extraAppearanceCard';
      card.append(
        row('Compact layout', checkbox('setCompact', prefs.compact, (v) => { prefs.compact = v; savePrefs(); applyExtraAppearance(); })),
        row('Reduce animations', checkbox('setReduceMotion', prefs.reduceMotion, (v) => { prefs.reduceMotion = v; savePrefs(); applyExtraAppearance(); })),
        row('Rotate featured banner', checkbox('setHeroRotate', prefs.heroRotate, (v) => { prefs.heroRotate = v; savePrefs(); if (typeof renderCatalogView === 'function' && ['home', 'movies', 'series'].includes(currentTab)) renderCatalogView(); })),
        row('Start page', select('setStartPage', [['home', 'Home'], ['movies', 'Movies'], ['series', 'Series'], ['library', 'Library'], ['history', 'History']], prefs.startPage, (v) => { prefs.startPage = v; savePrefs(); }))
      );
      iface.append(h, card);

      const h2 = el('h1', null, 'Home layout');
      h2.style.marginTop = '22px';
      const hint = el('p', 'muted small', 'Show / hide and reorder the rows on your home screen.');
      const list = el('div', 'scard');
      list.id = 'homeLayoutList';
      iface.append(h2, hint, list);
      renderHomeLayoutEditor();
    }

    const play = $('#ssec-playback');
    if (play && !$('#extraPlaybackCard')) {
      const card = el('div', 'scard');
      card.id = 'extraPlaybackCard';
      const clr = el('button', 'ghost sm', 'Clear');
      clr.type = 'button';
      clr.addEventListener('click', () => { localStorage.removeItem(SEARCH_KEY); refreshHistoryList(); toast(tr('Search history cleared.')); });
      const diag = el('button', 'ghost sm', 'Copy diagnostics');
      diag.type = 'button';
      diag.addEventListener('click', copyDiagnostics);
      card.append(
        row('Up Next countdown', select('setUpNextSecs', [['15', '15 s'], ['30', '30 s'], ['45', '45 s'], ['60', '60 s']], prefs.upNextSecs, (v) => { prefs.upNextSecs = Number(v); savePrefs(); })),
        row('Download notifications', checkbox('setNotifyDl', prefs.notifyDownload, (v) => { prefs.notifyDownload = v; savePrefs(); })),
        row('Arrow-key navigation (TV mode)', checkbox('setArrowNav', prefs.arrowNav, (v) => { prefs.arrowNav = v; savePrefs(); })),
        row('Search history', clr),
        row('Copy diagnostics', diag)
      );
      play.append(card);
    }
    walk($('#tabSettings'));
  }

  // Home-row editor ---------------------------------------------------
  function homeRowDefs() {
    const rows = [{ id: 'continue', title: 'Continue watching' }, { id: 'watchlist', title: 'My Watchlist' }];
    if (typeof CATALOG_DEFS !== 'undefined') CATALOG_DEFS.forEach((d) => rows.push({ id: d.id, title: d.title }));
    return rows;
  }
  window.getHomeRowOrder = () => {
    const ids = homeRowDefs().map((r) => r.id);
    const saved = Array.isArray(prefs.homeRowOrder) ? prefs.homeRowOrder.filter((id) => ids.includes(id)) : [];
    return [...saved, ...ids.filter((id) => !saved.includes(id))];
  };
  window.isHomeRowHidden = (id) => Array.isArray(prefs.homeRowHidden) && prefs.homeRowHidden.includes(id);

  function renderHomeLayoutEditor() {
    const list = $('#homeLayoutList');
    if (!list) return;
    list.replaceChildren();
    const defs = Object.fromEntries(homeRowDefs().map((r) => [r.id, r]));
    const order = window.getHomeRowOrder();
    const commit = (newOrder) => {
      prefs.homeRowOrder = newOrder;
      savePrefs();
      renderHomeLayoutEditor();
      if (['home', 'movies', 'series'].includes(currentTab)) renderCatalogView();
    };
    order.forEach((id, i) => {
      const r = el('div', 'srow');
      const hidden = window.isHomeRowHidden(id);
      const title = el('span', null, defs[id].title);
      if (hidden) title.style.opacity = '.45';
      const ctl = el('span');
      ctl.style.cssText = 'display:inline-flex;gap:6px';
      const eye = el('button', 'ghost sm', hidden ? 'Show' : 'Hide');
      eye.type = 'button';
      eye.addEventListener('click', () => {
        const set = new Set(prefs.homeRowHidden || []);
        if (set.has(id)) set.delete(id); else set.add(id);
        prefs.homeRowHidden = [...set];
        savePrefs();
        renderHomeLayoutEditor();
        if (['home', 'movies', 'series'].includes(currentTab)) renderCatalogView();
      });
      const up = el('button', 'ghost sm', '↑');
      up.type = 'button'; up.title = 'Move up'; up.disabled = i === 0;
      up.addEventListener('click', () => { const o = order.slice(); [o[i - 1], o[i]] = [o[i], o[i - 1]]; commit(o); });
      const dn = el('button', 'ghost sm', '↓');
      dn.type = 'button'; dn.title = 'Move down'; dn.disabled = i === order.length - 1;
      dn.addEventListener('click', () => { const o = order.slice(); [o[i + 1], o[i]] = [o[i], o[i + 1]]; commit(o); });
      ctl.append(eye, up, dn);
      r.append(title, ctl);
      list.append(r);
    });
    const reset = el('button', 'ghost sm', 'Reset layout');
    reset.type = 'button';
    reset.style.margin = '10px 0 0 auto';
    reset.addEventListener('click', () => { prefs.homeRowOrder = []; prefs.homeRowHidden = []; savePrefs(); renderHomeLayoutEditor(); if (['home', 'movies', 'series'].includes(currentTab)) renderCatalogView(); });
    list.append(reset);
    walk(list);
  }

  /* ------------------------------------------------------------------ *
   * 4. Search history (datalist on the main search box)
   * ------------------------------------------------------------------ */
  const SEARCH_KEY = 'sl_search_hist_v1';
  const readHist = () => { try { const a = JSON.parse(localStorage.getItem(SEARCH_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  function refreshHistoryList() {
    let dl = $('#qHistList');
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'qHistList'; document.body.append(dl); }
    dl.replaceChildren();
    readHist().forEach((q) => { const o = document.createElement('option'); o.value = q; dl.append(o); });
  }
  function rememberQuery(q) {
    q = (q || '').trim();
    if (!q || q.length > 120 || /^magnet:/i.test(q) || /^https?:/i.test(q)) return; // never store links
    const next = [q, ...readHist().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 12);
    try { localStorage.setItem(SEARCH_KEY, JSON.stringify(next)); } catch { /* quota */ }
    refreshHistoryList();
  }
  if ($('#q')) $('#q').setAttribute('list', 'qHistList');
  if ($('#searchForm')) $('#searchForm').addEventListener('submit', () => rememberQuery($('#q').value));
  refreshHistoryList();

  /* ------------------------------------------------------------------ *
   * 5. Download notifications
   * ------------------------------------------------------------------ */
  if (api && api.onDownload) {
    api.onDownload((d) => {
      if (!d || d.state !== 'completed' || prefs.notifyDownload === false) return;
      toast(`${tr('Download complete')}: ${d.name}`);
      try { if ('Notification' in window) new Notification('StreamLite — ' + tr('Download complete'), { body: d.name, silent: false }); } catch { /* not allowed */ }
    });
  }

  /* ------------------------------------------------------------------ *
   * 6. Spatial navigation (D-Pad / gamepad / optional arrow keys)
   * ------------------------------------------------------------------ */
  const FOCUSABLE = 'button:not([disabled]):not(.hidden), a[href], select:not([disabled]), input:not([disabled]):not([type=hidden]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function navScope() {
    const dlg = [...document.querySelectorAll('dialog[open]')].pop();
    if (dlg) return dlg;
    for (const sel of ['#ccMenu', '#partyMenu']) {
      const m = $(sel);
      if (m && !m.classList.contains('hidden')) return m;
    }
    const detail = $('#detailPage');
    if (detail && !detail.classList.contains('hidden')) return detail;
    return document;
  }

  function visible(elm) {
    if (!elm || elm.closest('.hidden')) return false;
    const r = elm.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    return r.bottom > -120 && r.top < window.innerHeight + 120;
  }

  function spatialMove(dir) {
    const scope = navScope();
    const cands = [...scope.querySelectorAll(FOCUSABLE)].filter(visible);
    if (!cands.length) return false;
    const cur = document.activeElement && cands.includes(document.activeElement) ? document.activeElement : null;
    if (!cur) {
      let best = null, bs = Infinity;
      for (const c of cands) {
        const r = c.getBoundingClientRect();
        const s = Math.max(0, r.top) * 2 + Math.max(0, r.left);
        if (s < bs) { bs = s; best = c; }
      }
      best.focus({ preventScroll: false });
      return true;
    }
    const fr = cur.getBoundingClientRect();
    const fx = fr.left + fr.width / 2, fy = fr.top + fr.height / 2;
    const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[dir];
    let best = null, bs = Infinity;
    for (const c of cands) {
      if (c === cur) continue;
      const r = c.getBoundingClientRect();
      const vx = r.left + r.width / 2 - fx, vy = r.top + r.height / 2 - fy;
      const primary = vx * dx + vy * dy;
      if (primary <= 0) continue;
      const perp = Math.abs(vx * dy - vy * dx);
      const score = primary + perp * 2.5;
      if (score < bs) { bs = score; best = c; }
    }
    if (best) {
      best.focus({ preventScroll: true });
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: prefs.reduceMotion ? 'auto' : 'smooth' });
      return true;
    }
    return false;
  }
  window.spatialMove = spatialMove;

  // Keyboard arrows -> spatial moves, only on Android TV / when enabled (never hijack desktop scrolling)
  document.addEventListener('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    if (!(isAndroid || prefs.arrowNav)) return;
    const player = $('#player');
    if (player && !player.classList.contains('hidden')) return;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox') || tag === 'SELECT') return;
    if (spatialMove(e.key)) e.preventDefault();
  }, true);

  /* ------------------------------------------------------------------ *
   * 7. Shortcuts overlay ("?")
   * ------------------------------------------------------------------ */
  function showShortcuts() {
    let dlg = $('#shortcutsDlg');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'shortcutsDlg';
      dlg.className = 'dlg';
      dlg.style.width = 'min(520px, 94vw)';
      const head = el('div');
      head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px';
      const h = el('h2', null, 'Keyboard shortcuts');
      h.style.margin = '0';
      const close = el('button', 'ghost sm', 'Close');
      close.type = 'button';
      close.addEventListener('click', () => dlg.close());
      head.append(h, close);
      const src = $('#ssec-shortcuts .scard');
      const body = src ? src.cloneNode(true) : el('div');
      const extra = el('div', 'srow');
      extra.append(el('span', null, 'Keyboard shortcuts'), Object.assign(el('kbd'), { textContent: '?' }));
      body.append(extra);
      dlg.append(head, body);
      document.body.append(dlg);
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
    }
    walk(dlg);
    if (!dlg.open) dlg.showModal();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    showShortcuts();
  });

  /* ------------------------------------------------------------------ *
   * 8. Crash guard + diagnostics
   * ------------------------------------------------------------------ */
  const errLog = [];
  let lastErrToast = 0;
  function logError(kind, err) {
    const msg = String((err && (err.stack || err.message)) || err || 'unknown').slice(0, 600);
    errLog.push(`[${new Date().toISOString()}] ${kind}: ${msg}`);
    if (errLog.length > 25) errLog.shift();
    const now = Date.now();
    if (now - lastErrToast > 15000) {
      lastErrToast = now;
      try { toast(tr('Something went wrong') + ' — ' + tr('Reload') + ': Ctrl+R', 6000); } catch { /* ignore */ }
    }
  }
  window.addEventListener('error', (e) => logError('error', e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));

  async function copyDiagnostics() {
    let version = '';
    try { version = api.appVersion ? await api.appVersion() : ($('#appVersionText') || {}).textContent || ''; } catch { /* ignore */ }
    const safePrefs = { ...prefs };
    ['debridKey', 'traktToken', 'traktClientId', 'anilistToken', 'proxyUrl', 'iptvM3u', 'iptvEpg'].forEach((k) => { if (safePrefs[k]) safePrefs[k] = '<redacted>'; });
    const text = [
      `StreamLite ${version}`,
      `UA: ${navigator.userAgent}`,
      `Lang: ${prefs.uiLang}  Theme: ${prefs.themePreset}  Desktop: ${!!(api && api.isDesktop)}`,
      `Prefs: ${JSON.stringify(safePrefs)}`,
      `Errors (${errLog.length}):`,
      ...errLog
    ].join('\n');
    try { await navigator.clipboard.writeText(text); toast(tr('Diagnostics copied.')); } catch { toast('Clipboard unavailable.'); }
  }

  /* ------------------------------------------------------------------ *
   * 9. Boot
   * ------------------------------------------------------------------ */
  buildSettings();
  applyExtraAppearance();
  applyLang();

  // keep translation + appearance in sync whenever prefs are saved by app.js
  const origApply = window.applyAppearanceAndLang || (typeof applyAppearanceAndLang === 'function' ? applyAppearanceAndLang : null);
  if (origApply) {
    document.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'setUiLang') setTimeout(() => { applyLang(); renderHomeLayoutEditor(); }, 0);
    });
  }

  // language <select> gets de/es options too
  const langSel = $('#setUiLang');
  if (langSel) {
    [['de', 'Deutsch'], ['es', 'Español']].forEach(([v, l]) => {
      if (![...langSel.options].some((o) => o.value === v)) { const o = document.createElement('option'); o.value = v; o.textContent = l; langSel.append(o); }
    });
    langSel.value = prefs.uiLang || 'en';
  }

  if (prefs.startPage && prefs.startPage !== 'home' && typeof switchTab === 'function') switchTab(prefs.startPage);
})();
