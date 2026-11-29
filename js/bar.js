import { generateCocktailId, normalizeStrength } from './cocktail-utils.js?v=3';
import { mountCocktailDbTab } from './cocktaildb.js?v=13';
import {
  addCocktail,
  addEvent,
  addShoppingListItem,
  checkAdminAccess,
  createFirebaseClient,
  deleteCocktail,
  deleteCocktailImage,
  deleteOrder,
  deleteShoppingListItem,
  fetchCocktailImage,
  listenToCocktails,
  listenToEvents,
  listenToInventory,
  listenToOrders,
  listenToShoppingList,
  saveCocktailImage,
  signInBartender,
  updateCocktail,
  updateEvent,
  updateInventory,
  updateOrder,
  updateShoppingListItem,
} from './firebase.js?v=4';
import { compressImageToWebP, escapeHtml, getCocktailImageCandidates, getIngredientNames, isCocktailAvailable, loadConfig, normalizeCocktailProperties, parseBarKey, sortCocktailsByName } from './shared.js?v=3';

const imageCache = new Map();

const state = {
  barKey: 'default',
  config: null,
  cocktails: [],
  inventory: {},
  shoppingList: [],
  inventorySubView: 'pantry',
  orders: [],
  events: [],
  activeTab: 'cocktails',
  searchQuery: '',
  filterNoImage: false,
  museumArchiveSearchQuery: '',
  museumSelectedFilterKey: null,
  selectedCocktailId: null,
  museumArchiveSelectedCocktailId: null,
  selectedOrderId: null,
  museumSelectedCustomItemId: null,
};

const cocktailPropertyOptions = [
  'Erfrischend',
  'Exotisch',
  'Aromatisch',
  'Fruchtig',
  'Würzig',
  'Nussig',
  'Spritzig',
  'Cremig',
  'Raffiniert',
  'Klassiker',
  'Classy',
  'Bitter',
  'Süß',
  'Sauer',
  'Hausmarke',
  'Bartenders Favourite',
];

const isMuseumView = window.location.pathname.toLowerCase().endsWith('/bar-museum.html');

const barNameElement = document.querySelector('#bar-name');
const barStatusElement = document.querySelector('#bar-status');
const guestLink = document.querySelector('#guest-link');
const museumGuestLink = document.querySelector('#museum-guest-link');
const barLink = document.querySelector('#bar-link');
const accessPanelElement = document.querySelector('#access-panel');
const unlockButton = document.querySelector('#unlock-bar');
const passwordInput = document.querySelector('#bar-password');
const emailInput = document.querySelector('#bar-email');
const dashboardElement = document.querySelector('#bar-dashboard');
const tabContentElement = document.querySelector('#tab-content');
let tabButtons = Array.from(document.querySelectorAll('.tab-button'));

function getStorageKey(key) {
  return `cocktailbar-${key}-${state.barKey}`;
}

function resetBarState() {
  state.cocktails = [];
  state.inventory = {};
  state.shoppingList = [];
  state.inventorySubView = 'pantry';
  state.orders = [];
  state.events = [];
}

function loadStoredState() {
  const savedOrders = JSON.parse(localStorage.getItem(getStorageKey('orders')) || 'null');
  state.orders = Array.isArray(savedOrders) ? savedOrders : [];
}

function getConfiguredBarKey() {
  return state.config?.barId || state.barKey;
}

function getGuestViewUrl() {
  const guestUrl = new URL('./index.html', window.location.href);
  guestUrl.searchParams.set('bar', getConfiguredBarKey());
  return guestUrl;
}

function getBarViewUrl() {
  const barUrl = new URL('./bar.html', window.location.href);
  barUrl.searchParams.set('bar', getConfiguredBarKey());
  return barUrl;
}

function getFilterDefinitionContent() {
  const defaults = {
    'Erfrischend': {
      text: 'Ein erfrischender Cocktail für warme Tage.',
      bullets: ['Kühl serviert', 'Durstlöschend'],
    },
    'Exotisch': {
      text: 'Urlaubsfeeling im Glas mit tropischen Früchten.',
      bullets: ['Fruchtig', 'Ausgefallen'],
    },
    'Aromatisch': {
      text: 'Besondere Geschmackskomposition mit tiefem Aroma.',
      bullets: ['Vielschichtig', 'Kräftig im Duft'],
    },
    'Fruchtig': {
      text: 'Fokus auf fruchtigen Noten und Säften.',
      bullets: ['Süffig', 'Natürliche Süße'],
    },
    'Würzig': {
      text: 'Ein Cocktail mit Charakter und leichten Gewürznoten.',
      bullets: ['Kräftiger Abgang', 'Wärmendes Profil'],
    },
    'Nussig': {
      text: 'Samtige und nussige Aromen für ein volles Mundgefühl.',
      bullets: ['Weich', 'Vollmundig'],
    },
    'Spritzig': {
      text: 'Lebendig und frisch durch Kohlensäure.',
      bullets: ['Prickelnd', 'Belebend'],
    },
    'Cremig': {
      text: 'Ein weicher, sahniger Cocktail mit Dichte.',
      bullets: ['Samtig', 'Sättigend'],
    },
    'Raffiniert': {
      text: 'Ein feiner, durchdachter Cocktail mit Twist.',
      bullets: ['Elegant', 'Besondere Zutaten'],
    },
    'Klassiker': {
      text: 'Zeitlose und weltweit bekannte Rezepturen.',
      bullets: ['Bewährt', 'Immer eine gute Wahl'],
    },
    'Classy': {
      text: 'Ein stilvoller Drink für besondere Anlässe.',
      bullets: ['Sauber', 'Vornehm'],
    },
    'Bitter': {
      text: 'Ein herber Drink für Freunde kräftiger Aromen.',
      bullets: ['Herb', 'Kontrastreich'],
    },
    'Süß': {
      text: 'Ein angenehm süßer Drink für Liebhaber von Desserts.',
      bullets: ['Zugänglich', 'Gefällig'],
    },
    'Sauer': {
      text: 'Ein frischer Drink mit dominanter Zitrusnote.',
      bullets: ['Belebend', 'Klar'],
    },
    'Hausmarke': {
      text: 'Spezielle Eigenkreationen unserer Bar.',
      bullets: ['Nur hier erhältlich', 'Besonders zu empfehlen'],
    },
    'Bartenders Favourite': {
      text: 'Eine persönliche Empfehlung des Barkeepers.',
      bullets: ['Lieblingsdrink', 'Besonders lecker'],
    },
  };

  const configured = state.config?.museum?.filterDefinitions || {};
  return { ...defaults, ...configured };
}

function getFilterDefinitionBulletPoints(filterKey) {
  return getFilterDefinitionContent()[filterKey]?.bullets || [
    `Passt zur Kategorie ${filterKey} im Bar-Museum.`,
    'Hilft bei der schnellen Einordnung passender Cocktails.',
    'Dient im Bar-Museum als kompakte Erklärung zur Filterkategorie.',
  ];
}

function getFilterDefinitionStorageKey() {
  return getStorageKey('filter-definitions');
}

function getFilterDefinitionKeys() {
  return Array.from(new Set(cocktailPropertyOptions)).sort((left, right) => left.localeCompare(right, 'de', { sensitivity: 'base' }));
}

function loadFilterDefinitions() {
  const contentByFilter = getFilterDefinitionContent();

  return getFilterDefinitionKeys().reduce((definitions, filterKey) => {
    definitions[filterKey] = contentByFilter[filterKey]?.text || `Beispieltext_${filterKey}`;
    return definitions;
  }, {});
}

function saveFilterDefinitions() {
  localStorage.setItem(getFilterDefinitionStorageKey(), JSON.stringify(state.filterDefinitions || {}));
}

function saveState() {
  localStorage.setItem(getStorageKey('orders'), JSON.stringify(state.orders));
}

function setAccessState(isUnlocked) {
  if (accessPanelElement && dashboardElement) {
    accessPanelElement.hidden = isUnlocked;
    dashboardElement.hidden = !isUnlocked;
    accessPanelElement.style.display = isUnlocked ? 'none' : '';
    dashboardElement.style.display = isUnlocked ? '' : 'none';
  }
}

function ensureAccess() {
  const sessionKey = getStorageKey('access');
  if (sessionStorage.getItem(sessionKey) === 'true') {
    return true;
  }

  setAccessState(false);
  return false;
}

async function unlockBar() {
  const sessionKey = getStorageKey('access');
  const enteredPassword = passwordInput?.value || '';
  const enteredEmail = emailInput?.value || '';

  if (!enteredEmail || !enteredPassword) {
    alert('Bitte E-Mail und Passwort eingeben.');
    return;
  }

  try {
    await signInBartender(enteredEmail, enteredPassword);
    
    // Prüfen, ob die E-Mail auch wirklich zur Bar gehört
    try {
      await checkAdminAccess(state.config?.barId || state.barKey);
    } catch (dbError) {
      // Wenn das fehlschlägt, ist der User nicht der Admin dieser Bar
      alert('Diese E-Mail ist nicht als Barkeeper für diese Bar berechtigt.');
      return;
    }

    sessionStorage.setItem(sessionKey, 'true');
    setAccessState(true);
    init();
  } catch (error) {
    console.error(error);
    alert('Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort überprüfen.');
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  tabButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === tab);
  });
  renderContent();
}

function getAllIngredients() {
  const activeCocktails = state.cocktails.filter(c => !c.notAvailable);
  return Array.from(new Set(activeCocktails.flatMap((cocktail) => getIngredientNameList(cocktail)))).sort();
}

function attachCocktailImages() {
  const cards = tabContentElement?.querySelectorAll('.editor-card') || [];

  cards.forEach(async (card) => {
    const imageHost = card.querySelector('[data-image-host]');
    if (!imageHost) {
      return;
    }

    const cocktailId = card.dataset.cocktailId;
    const cocktail = state.cocktails.find((item) => item.id === cocktailId);
    if (!cocktail) {
      imageHost.innerHTML = '';
      return;
    }

    const barId = state.config?.barId || state.barKey;
    const slug = generateCocktailId(cocktail.name || cocktail.id || 'cocktail');
    const localImagePath = `./config/images/${barId}/${slug}.png`;

    const renderImg = (src) => {
      imageHost.innerHTML = `<img src="${src}" class="editor-image" alt="${(cocktail.name || 'Cocktail').replace(/"/g, '&quot;')}" onerror="this.style.display='none';" />`;
    };

    if (cocktail.hasImage || cocktail.image) {
      if (imageCache.has(cocktailId)) {
        renderImg(imageCache.get(cocktailId));
        return;
      }
      imageHost.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:0.8rem;color:var(--color-text-muted);">Lädt...</div>';
      try {
        const dataUrl = await fetchCocktailImage(barId, cocktailId);
        if (dataUrl) {
          imageCache.set(cocktailId, dataUrl);
          renderImg(dataUrl);
        } else {
          renderImg(localImagePath);
        }
      } catch (e) {
        renderImg(localImagePath);
      }
    } else {
      renderImg(localImagePath);
    }
  });
}

function parseIngredientDetail(detailValue) {
  const trimmed = String(detailValue || '').trim();

  if (!trimmed) {
    return { amount: '', unit: '' };
  }

  const amountMatch = trimmed.match(/^([0-9.,/]+(?:\s+[0-9.,/]+)*)\s*(.*)$/);

  if (!amountMatch) {
    return { amount: '', unit: trimmed };
  }

  return {
    amount: amountMatch[1].trim(),
    unit: amountMatch[2].trim(),
  };
}

function normalizeIngredients(cocktail) {
  if (!cocktail || !Array.isArray(cocktail.ingredients)) {
    return [];
  }

  return cocktail.ingredients
    .map((ingredient) => {
      if (typeof ingredient === 'string') {
        return { name: ingredient, amount: '', unit: '' };
      }

      if (ingredient && typeof ingredient === 'object') {
        return {
          name: String(ingredient.name || '').trim(),
          amount: String(ingredient.amount || '').trim(),
          unit: String(ingredient.unit || '').trim(),
        };
      }

      return { name: '', amount: '', unit: '' };
    })
    .filter((ingredient) => ingredient.name || ingredient.amount || ingredient.unit);
}

function getIngredientNameList(cocktail) {
  return normalizeIngredients(cocktail)
    .map((ingredient) => ingredient.name)
    .filter(Boolean);
}

function getIngredientDisplayEntries(cocktail) {
  return normalizeIngredients(cocktail).map((ingredient) => {
    const detailParts = [ingredient.amount, ingredient.unit].filter(Boolean);
    const detailText = detailParts.join(' ');
    return [ingredient.name, detailText].filter(Boolean).join(' · ');
  });
}

function getCocktailStrengthValue(cocktail) {
  return normalizeStrength(cocktail?.strength || (cocktail?.alcoholic === false ? 'alkoholfrei' : 'ausgewogen'));
}

function getCocktailStrengthLabel(cocktail) {
  const strength = getCocktailStrengthValue(cocktail);

  if (strength === 'alkoholfrei') {
    return 'Alkoholfrei';
  }

  if (strength === 'intensiv') {
    return 'Intensiv';
  }

  if (strength === 'mild') {
    return 'Mild';
  }

  return 'Ausgewogen';
}

function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function matchesSearchQuery(cocktail, query) {
  const normalizedQuery = normalizeSearchText(query);

  if (!normalizedQuery) {
    return true;
  }

  const haystack = normalizeSearchText([
    cocktail?.name || '',
    getIngredientNameList(cocktail).join(' '),
  ].join(' '));

  if (haystack.includes(normalizedQuery)) {
    return true;
  }

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
}

function getFilteredCocktails() {
  let allCocktails = sortCocktailsByName(state.cocktails);

  if (state.filterNoImage) {
    allCocktails = allCocktails.filter((cocktail) => !cocktail.hasImage && !cocktail.image);
  }

  if (!state.searchQuery) {
    return allCocktails;
  }

  return allCocktails.filter((cocktail) => matchesSearchQuery(cocktail, state.searchQuery));
}

function renderCocktailsTab(options = {}) {
  const { preserveSearchFocus = false, searchSelectionStart = null, searchSelectionEnd = null } = options;
  const ingredients = getAllIngredients();
  const filteredCocktails = getFilteredCocktails();
  const previousListScrollTop = tabContentElement?.querySelector('.cocktail-list')?.scrollTop || 0;

  if (!filteredCocktails.length) {
    state.selectedCocktailId = null;
  } else if (!filteredCocktails.some((cocktail) => cocktail.id === state.selectedCocktailId)) {
    state.selectedCocktailId = filteredCocktails[0].id;
  }

  const selectedCocktail = filteredCocktails.find((cocktail) => cocktail.id === state.selectedCocktailId) || null;

  tabContentElement.innerHTML = `
    <div class="section-title">
      <h3>Cocktails bearbeiten</h3>
      <button class="primary-button" id="add-cocktail" type="button">+ Cocktail hinzufügen</button>
    </div>
    <div style="display: flex; gap: 0.5rem; align-items: flex-end; margin-bottom: 0.75rem; flex-wrap: wrap;">
      <label class="filter-search-field" style="flex: 1; margin: 0; min-width: 180px;">
        <span>Cocktail suchen</span>
        <input id="bartender-cocktail-search" type="search" placeholder="Name oder Zutat" value="${escapeHtml(state.searchQuery)}" />
      </label>
      <button type="button" class="filter-chip filter-chip-no-image ${state.filterNoImage ? 'active' : ''}" data-action="toggle-bartender-no-image" style="height: 42px; padding: 0 0.85rem; font-size: 0.85rem; cursor: pointer; border-radius: 0.6rem; border: 1px solid var(--color-surface-border); display: inline-flex; align-items: center; gap: 0.35rem;">
        📷 Ohne Bild
      </button>
    </div>
    <div class="cocktail-layout">
      <div class="cocktail-list" aria-label="Cocktail-Liste">
        ${filteredCocktails.length ? filteredCocktails.map((cocktail) => {
    const isAvailable = isCocktailAvailable(cocktail, state.inventory);
    return `
            <button class="cocktail-list-item ${selectedCocktail?.id === cocktail.id ? 'active' : ''} ${isAvailable ? '' : 'disabled'}" type="button" data-role="select-cocktail" data-id="${cocktail.id}">
              <span>${cocktail.name || 'Unbenannter Cocktail'}</span>
              <span class="badge">${isAvailable ? getCocktailStrengthLabel(cocktail) : 'Nicht verfügbar'}</span>
            </button>
          `;
  }).join('') : '<p class="empty-state">Noch keine Cocktails angelegt.</p>'}
      </div>
      <div class="cocktail-detail-panel">
        ${selectedCocktail ? `
          <div class="editor-card" data-cocktail-id="${selectedCocktail.id}">
            <div class="editor-main-layout">
              <div class="editor-image-column">
                <div class="editor-image-host" data-image-host></div>
                <div class="editor-image-actions" style="display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.5rem; width: 100%; max-width: 140px;">
                  <button class="secondary-button" data-action="upload-image" type="button" style="padding: 0.4rem; font-size: 0.85rem;">Bild hochladen</button>
                  ${(selectedCocktail.hasImage || selectedCocktail.image) ? '<button class="danger-button" data-action="remove-image" type="button" style="padding: 0.4rem; font-size: 0.85rem;">Bild entfernen</button>' : ''}
                  <input type="file" class="image-upload-input" accept="image/*" style="display: none;" />
                </div>
              </div>
              <div class="editor-grid">
                <label class="editor-row">
                  <span>Name</span>
                  <input type="text" data-field="name" value="${(selectedCocktail.name || '').replace(/"/g, '&quot;')}" />
                </label>
                <div class="editor-row">
                  <span>Zutaten</span>
                  <div class="ingredient-list" data-ingredient-list>
                    ${normalizeIngredients(selectedCocktail).length ? normalizeIngredients(selectedCocktail).map((ingredient, index) => `
                      <div class="ingredient-row" data-ingredient-index="${index}" draggable="true" style="display: flex; flex-wrap: nowrap; align-items: center; gap: 0.5rem; width: 100%; max-width: 100%; margin-bottom: 0.5rem;">
                        <span class="drag-handle" style="cursor: grab; user-select: none; display: flex; align-items: center; justify-content: center; color: var(--text-muted, #888); flex: 1; min-width: 0; width: 0;" title="Verschieben">☰</span>
                        <input type="text" data-field="ingredient-name" value="${escapeHtml(ingredient.name)}" placeholder="Name" style="flex: 5; min-width: 0; width: 0;" />
                        <input type="text" data-field="ingredient-detail" value="${escapeHtml([ingredient.amount, ingredient.unit].filter(Boolean).join(' '))}" placeholder="Menge / Einheit" style="flex: 2; min-width: 0; width: 0;" />
                        <button class="danger-button" data-action="remove-ingredient" type="button" style="flex: 2; min-width: 0; width: 0; padding: 0.5rem 0;">×</button>
                      </div>
                    `).join('') : '<p class="empty-state">Noch keine Zutaten angelegt.</p>'}
                    <button class="secondary-button" data-action="add-ingredient" type="button">+</button>
                  </div>
                </div>
                <label class="editor-row">
                  <span>Kommentar für die Bestellübersicht</span>
                  <textarea data-field="comment" rows="3">${escapeHtml(selectedCocktail.comment || '')}</textarea>
                </label>
                <div class="editor-row">
                  <span>Eigenschaften</span>
                  <div class="property-options">
                    ${cocktailPropertyOptions.map((property) => `
                      <label class="property-chip">
                        <input type="checkbox" data-property="${property}" ${normalizeCocktailProperties(selectedCocktail).includes(property) ? 'checked' : ''} />
                        <span>${property}</span>
                      </label>
                    `).join('')}
                  </div>
                </div>
                <label class="editor-row">
                  <span>Stärke</span>
                  <select data-field="strength">
                    <option value="alkoholfrei" ${getCocktailStrengthValue(selectedCocktail) === 'alkoholfrei' ? 'selected' : ''}>alkoholfrei</option>
                    <option value="mild" ${selectedCocktail.strength === 'mild' ? 'selected' : ''}>mild</option>
                    <option value="ausgewogen" ${selectedCocktail.strength === 'ausgewogen' || !selectedCocktail.strength ? 'selected' : ''}>ausgewogen</option>
                    <option value="intensiv" ${selectedCocktail.strength === 'intensiv' ? 'selected' : ''}>intensiv</option>
                  </select>
                </label>
                <label>
                  <input type="checkbox" data-field="daily" ${selectedCocktail.daily ? 'checked' : ''} /> Tageskarte
                </label>
                <label>
                  <input type="checkbox" data-field="notAvailable" ${selectedCocktail.notAvailable ? 'checked' : ''} /> Nicht verfügbar
                </label>
              </div>
            </div>
            <div class="editor-actions">
              <button class="primary-button" data-action="save" data-id="${selectedCocktail.id}" type="button">Speichern</button>
              <button class="danger-button" data-action="remove" data-id="${selectedCocktail.id}" type="button">Entfernen</button>
            </div>
          </div>
        ` : '<p class="empty-state">Noch keine Cocktails angelegt.</p>'}
      </div>
    </div>
  `;

  attachCocktailImages();

  const searchInput = tabContentElement.querySelector('#bartender-cocktail-search');
  if (searchInput) {
    searchInput.value = state.searchQuery;
    if (preserveSearchFocus) {
      searchInput.focus();
      if (typeof searchSelectionStart === 'number' && typeof searchSelectionEnd === 'number') {
        searchInput.setSelectionRange(searchSelectionStart, searchSelectionEnd);
      }
    }

    searchInput.addEventListener('input', (event) => {
      const target = event.target;
      state.searchQuery = event.target.value;
      renderContent({
        preserveSearchFocus: true,
        searchSelectionStart: target.selectionStart,
        searchSelectionEnd: target.selectionEnd,
      });
    });
  }

  requestAnimationFrame(() => {
    const cocktailList = tabContentElement?.querySelector('.cocktail-list');
    if (cocktailList) {
      cocktailList.scrollTop = previousListScrollTop;
    }
  });

  const addButton = tabContentElement.querySelector('#add-cocktail');
  if (addButton) {
    addButton.addEventListener('click', async () => {
      try {
        const newCocktail = {
          name: 'Neuer Cocktail',
          ingredients: [],
          daily: false,
          notAvailable: false,
          available: true,
          strength: 'ausgewogen',
          comment: '',
        };
        const savedCocktail = await addCocktail(state.config?.barId || state.barKey, newCocktail);
        if (savedCocktail?.id) {
          state.cocktails = [...state.cocktails.filter((cocktail) => cocktail.id !== savedCocktail.id), savedCocktail];
          state.selectedCocktailId = savedCocktail.id;
          renderContent();
        }
      } catch (error) {
        console.error('Cocktail konnte nicht gespeichert werden.', error);
        alert('Cocktail konnte nicht gespeichert werden.');
      }
    });
  }
}

function renderMuseumEventsTab() {
  const events = state.events || [];

  const grandTotalStats = {};
  events.forEach(event => {
    const stats = event.statistics || {};
    Object.keys(stats).forEach(cocktailId => {
      grandTotalStats[cocktailId] = (grandTotalStats[cocktailId] || 0) + stats[cocktailId];
    });
  });

  const getCocktailName = (id) => {
    const cocktail = state.cocktails.find(c => c.id === id);
    return cocktail ? cocktail.name : 'Unbekannter Cocktail';
  };

  const renderStats = (statsObj) => {
    const sortedIds = Object.keys(statsObj).sort((a, b) => statsObj[b] - statsObj[a]);
    if (sortedIds.length === 0) return '<p class="empty-state">Noch keine Daten.</p>';

    return `
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${sortedIds.map(id => `
          <li style="display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid var(--color-secondary-surface);">
            <span>${escapeHtml(getCocktailName(id))}</span>
            <strong>${statsObj[id]}x</strong>
          </li>
        `).join('')}
      </ul>
    `;
  };

  tabContentElement.innerHTML = `
    <div class="section-title">
      <h3>Event-Statistiken</h3>
      <span>Gesamt über alle Events</span>
    </div>
    
    <details style="background: var(--color-surface); padding: 1.5rem; border-radius: 8px; margin-bottom: 2rem;">
      <summary style="font-weight: bold; cursor: pointer; outline: none; margin: -1.5rem; padding: 1.5rem;">Gesamtstatistik ausklappen</summary>
      <div style="margin-top: 1.5rem;">
        ${renderStats(grandTotalStats)}
      </div>
    </details>

    <div class="section-title">
      <h3>Einzelne Events</h3>
    </div>
    
    <div style="display: flex; flex-direction: column; gap: 1rem;">
      ${events.length ? [...events].reverse().map(event => `
        <div style="border: 1px solid var(--border-color, #ddd); padding: 1rem; border-radius: 8px;">
          <h4 style="margin-top: 0; margin-bottom: 0.5rem;">
            ${event.status === 'active' ? '🔴 Aktives Event' : `✅ ${escapeHtml(event.name || 'Abgeschlossenes Event')}`}
          </h4>
          <p style="font-size: 0.9em; color: var(--text-muted, #666); margin-top: 0; margin-bottom: 1rem;">
            Start: ${new Date(event.createdAt).toLocaleString('de-DE')}
            ${event.endTime ? `<br>Ende: ${new Date(event.endTime).toLocaleString('de-DE')}` : ''}
          </p>
          ${renderStats(event.statistics || {})}
        </div>
      `).join('') : '<p class="empty-state">Bisher keine Events gestartet.</p>'}
    </div>
  `;
}

function renderMuseumArchiveTab(options = {}) {
  const { preserveSearchFocus = false, searchSelectionStart = null, searchSelectionEnd = null } = options;

  let archivedCocktails = state.cocktails.filter((cocktail) => !isCocktailAvailable(cocktail, state.inventory));

  if (state.museumArchiveSearchQuery) {
    const q = state.museumArchiveSearchQuery.toLowerCase();
    archivedCocktails = archivedCocktails.filter((c) => {
      if (c.name && c.name.toLowerCase().includes(q)) return true;
      const ingredients = getIngredientNames(c);
      if (ingredients.some(i => i.toLowerCase().includes(q))) return true;
      return false;
    });
  }

  archivedCocktails = sortCocktailsByName(archivedCocktails);

  if (!archivedCocktails.length) {
    state.museumArchiveSelectedCocktailId = null;
  } else if (!archivedCocktails.some(c => c.id === state.museumArchiveSelectedCocktailId)) {
    state.museumArchiveSelectedCocktailId = archivedCocktails[0].id;
  }

  const selectedCocktail = archivedCocktails.find(c => c.id === state.museumArchiveSelectedCocktailId) || null;
  const previousListScrollTop = tabContentElement?.querySelector('.cocktail-list')?.scrollTop || 0;

  tabContentElement.innerHTML = `
    <div class="section-title">
      <h3>Cocktail-Archiv</h3>
      <span>Aktuell nicht verfügbare Cocktails</span>
    </div>
    <label class="filter-search-field">
      <span>Cocktail suchen</span>
      <input id="museum-archive-search" type="search" placeholder="Name oder Zutat" value="${escapeHtml(state.museumArchiveSearchQuery)}" />
    </label>
    <div class="cocktail-layout">
      <div class="cocktail-list" aria-label="Cocktail-Liste">
        ${archivedCocktails.length ? archivedCocktails.map((cocktail) => `
          <button class="cocktail-list-item ${selectedCocktail?.id === cocktail.id ? 'active' : ''}" type="button" data-role="select-archive-cocktail" data-id="${cocktail.id}">
            <span>${escapeHtml(cocktail.name || 'Unbenannter Cocktail')}</span>
          </button>
        `).join('') : '<p class="empty-state">Keine Cocktails im Archiv gefunden.</p>'}
      </div>
      <div class="cocktail-detail-panel">
        ${selectedCocktail ? `
          <div class="editor-card" data-cocktail-id="${selectedCocktail.id}">
            <div class="editor-main-layout">
              <div class="editor-image-column">
                <div class="editor-image-host" data-image-host style="pointer-events: none;"></div>
              </div>
              <div class="editor-grid" style="align-content: flex-start; gap: 1rem;">
                <h3 style="margin: 0; font-size: 1.5rem;">${escapeHtml(selectedCocktail.name || 'Unbenannter Cocktail')}</h3>
                <div style="font-size: 0.9rem; color: var(--text-muted, #666);">
                  <strong>Zutaten:</strong> ${getIngredientNames(selectedCocktail).length ? escapeHtml(getIngredientNames(selectedCocktail).join(' · ')) : 'Keine Angaben'}
                </div>
                ${normalizeCocktailProperties(selectedCocktail).length ? `
                  <div class="property-options" style="margin-top: 0.5rem; display: flex; flex-wrap: wrap; gap: 0.5rem;">
                    ${normalizeCocktailProperties(selectedCocktail).map(prop => `
                      <span class="property-chip" style="pointer-events: none; opacity: 0.8; font-size: 0.8rem; padding: 0.2rem 0.6rem; border-radius: 12px; background: var(--color-surface); border: 1px solid var(--color-secondary-surface);">
                        ${escapeHtml(prop)}
                      </span>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            </div>
          </div>
        ` : '<p class="empty-state">Bitte wählen Sie einen Cocktail aus.</p>'}
      </div>
    </div>
  `;

  attachCocktailImages();

  const searchInput = tabContentElement.querySelector('#museum-archive-search');
  if (searchInput) {
    searchInput.value = state.museumArchiveSearchQuery;
    if (preserveSearchFocus) {
      searchInput.focus();
      if (typeof searchSelectionStart === 'number' && typeof searchSelectionEnd === 'number') {
        searchInput.setSelectionRange(searchSelectionStart, searchSelectionEnd);
      }
    }

    searchInput.addEventListener('input', (event) => {
      const target = event.target;
      state.museumArchiveSearchQuery = event.target.value;
      renderMuseumArchiveTab({
        preserveSearchFocus: true,
        searchSelectionStart: target.selectionStart,
        searchSelectionEnd: target.selectionEnd,
      });
    });
  }

  requestAnimationFrame(() => {
    const cocktailList = tabContentElement?.querySelector('.cocktail-list');
    if (cocktailList) {
      cocktailList.scrollTop = previousListScrollTop;
    }
  });
}

function renderMuseumFilterDefinitionsTab() {
  if (!tabContentElement) {
    return;
  }

  const filterKeys = getFilterDefinitionKeys();

  if (!filterKeys.length) {
    tabContentElement.innerHTML = '<p class="empty-state">Keine Filterdefinitionen in der Konfiguration gefunden.</p>';
    return;
  }

  if (!state.museumSelectedFilterKey || !filterKeys.includes(state.museumSelectedFilterKey)) {
    state.museumSelectedFilterKey = filterKeys[0];
  }

  const allContents = getFilterDefinitionContent();
  const selectedContent = allContents[state.museumSelectedFilterKey] || {
    text: state.filterDefinitions?.[state.museumSelectedFilterKey] || '',
    bullets: getFilterDefinitionBulletPoints(state.museumSelectedFilterKey)
  };

  tabContentElement.innerHTML = `
    <div class="museum-layout">
      <div class="museum-filter-list">
        ${filterKeys.map((key) => `
          <button class="cocktail-list-item ${state.museumSelectedFilterKey === key ? 'active' : ''}" type="button" data-role="select-museum-filter" data-id="${escapeHtml(key)}">
            <span>${escapeHtml(key)}</span>
          </button>
        `).join('')}
      </div>
      <div class="museum-editor-panel">
        <div class="editor-card static-card">
          <div class="editor-header">
            <h3>${escapeHtml(state.museumSelectedFilterKey)}</h3>
          </div>
          <div class="editor-body">
            <p style="white-space: pre-line; line-height: 1.5; margin-bottom: 1rem;">
              ${escapeHtml(selectedContent.text)}
            </p>
            ${selectedContent.bullets && selectedContent.bullets.length ? `
              <ul style="list-style: disc; margin-left: 1.5rem; line-height: 1.5;">
                ${selectedContent.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
              </ul>
            ` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderMuseumCustomTab() {
  if (!tabContentElement) {
    return;
  }

  const customTabs = state.config.museum?.customTabs || [];
  const tabId = state.activeTab.replace('custom-', '');
  const tabData = customTabs.find(t => t.id === tabId);

  if (!tabData || !tabData.items || !tabData.items.length) {
    tabContentElement.innerHTML = '<p class="empty-state">Keine Inhalte für diesen Tab gefunden.</p>';
    return;
  }

  const items = tabData.items;

  if (!state.museumSelectedCustomItemId || !items.find(i => i.id === state.museumSelectedCustomItemId)) {
    state.museumSelectedCustomItemId = items[0].id;
  }

  const selectedItem = items.find(i => i.id === state.museumSelectedCustomItemId);
  const imageSource = `./config/images/${state.config.barId || state.barKey}/${selectedItem.id}.jpg`;

  tabContentElement.innerHTML = `
    <div class="museum-layout">
      <div class="museum-filter-list">
        ${items.map((item) => `
          <button class="cocktail-list-item ${state.museumSelectedCustomItemId === item.id ? 'active' : ''}" type="button" data-role="select-museum-custom-item" data-id="${escapeHtml(item.id)}">
            <span>${escapeHtml(item.name || item.title || item.id)}</span>
          </button>
        `).join('')}
      </div>
      <div class="museum-editor-panel">
        <div class="editor-card static-card">
          <div class="editor-header">
            <h3>${escapeHtml(selectedItem.name || selectedItem.title || selectedItem.id)}</h3>
          </div>
          <div class="editor-body">
            <div class="cocktail-image-host" style="margin-bottom: 1rem;">
              <img src="${imageSource}" alt="${escapeHtml(selectedItem.name || selectedItem.title || selectedItem.id)}" onerror="this.style.display='none'" />
            </div>
            ${selectedItem.description ? `<p style="white-space: pre-line; line-height: 1.5; margin-bottom: 1rem;">${escapeHtml(selectedItem.description)}</p>` : ''}
            ${selectedItem.volume ? `<p><strong>Volumen:</strong> ${escapeHtml(selectedItem.volume)}</p>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderInventoryTab() {
  const isShoppingList = state.inventorySubView === 'shoppingList';
  const openShoppingCount = (state.shoppingList || []).filter(item => !item.checked).length;
  const totalShoppingCount = (state.shoppingList || []).length;

  const subNavHtml = `
    <div class="inventory-subnav">
      <button type="button" class="sub-tab-button ${!isShoppingList ? 'active' : ''}" data-action="switch-inventory-subview" data-subview="pantry">
        📦 Vorratskammer
      </button>
      <button type="button" class="sub-tab-button ${isShoppingList ? 'active' : ''}" data-action="switch-inventory-subview" data-subview="shoppingList">
        🛒 Einkaufsliste
        ${totalShoppingCount > 0 ? `<span class="badge" title="${openShoppingCount} offene Artikel">${openShoppingCount > 0 ? openShoppingCount : '✓'}</span>` : ''}
      </button>
    </div>
  `;

  if (isShoppingList) {
    const shoppingItems = [...(state.shoppingList || [])];
    shoppingItems.sort((a, b) => {
      if (Boolean(a.checked) !== Boolean(b.checked)) {
        return a.checked ? 1 : -1;
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    const checkedCount = shoppingItems.filter(i => i.checked).length;

    tabContentElement.innerHTML = `
      ${subNavHtml}
      <div class="shopping-list-view-container">
        <div class="section-title" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem;">
          <h3 style="margin: 0;">Einkaufsliste</h3>
          ${checkedCount > 0 ? `
            <button type="button" class="danger-button" data-action="clear-checked-shopping-items" style="font-size: 0.85rem; padding: 0.4rem 0.75rem;">
              Erledigte löschen (${checkedCount})
            </button>
          ` : ''}
        </div>

        <div class="shopping-add-bar" style="display: flex; gap: 0.5rem; margin-bottom: 1.25rem;">
          <input type="text" id="shopping-item-input" placeholder="Zutat oder Notiz hinzufügen..." style="flex: 1; min-width: 0; padding: 0.6rem 0.85rem; border-radius: 0.6rem; border: 1px solid var(--color-surface-border, #e5e7eb); font: inherit;" />
          <button type="button" class="primary-button" data-action="add-custom-shopping-item" style="padding: 0.6rem 1rem; white-space: nowrap;">
            + Hinzufügen
          </button>
        </div>

        <div class="shopping-items-list" style="display: grid; gap: 0.6rem;">
          ${shoppingItems.length ? shoppingItems.map((item) => {
            const isChecked = Boolean(item.checked);
            const isAvailableInInventory = state.inventory[item.name] === true;
            return `
              <div class="shopping-item-card ${isChecked ? 'is-checked' : ''}" style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.75rem 0.9rem; border: 1px solid var(--color-surface-border, #e5e7eb); border-radius: 0.75rem; background: var(--color-surface, #fff); transition: all 0.15s ease; ${isChecked ? 'opacity: 0.65; background: var(--color-surface-border, #f9fafb);' : ''}">
                <label style="display: flex; align-items: center; gap: 0.65rem; flex: 1; min-width: 0; cursor: pointer; margin: 0;">
                  <input type="checkbox" data-action="toggle-shopping-item" data-shopping-id="${item.id}" data-name="${escapeHtml(item.name)}" ${isChecked ? 'checked' : ''} style="width: 1.15rem; height: 1.15rem; cursor: pointer;" />
                  <span class="shopping-item-text" style="${isChecked ? 'text-decoration: line-through;' : ''} word-break: break-word;">
                    ${escapeHtml(item.name)}
                  </span>
                </label>
                <div style="display: flex; align-items: center; gap: 0.5rem; flex-shrink: 0;">
                  ${isChecked ? `
                    <span class="shopping-status-badge is-available" title="Automatisch im Vorrat als vorhanden markiert" style="font-size: 0.75rem; padding: 0.2rem 0.5rem; border-radius: 0.35rem; background: rgba(15, 118, 110, 0.12); color: var(--color-primary, #0f766e); font-weight: 500;">
                      ✓ Vorrätig
                    </span>
                  ` : isAvailableInInventory ? `
                    <span class="shopping-status-badge" title="Zutat ist im Vorrat vorhanden" style="font-size: 0.75rem; padding: 0.2rem 0.5rem; border-radius: 0.35rem; background: var(--color-surface-border, #f3f4f6); color: var(--color-text-muted, #6b7280);">
                      im Vorrat
                    </span>
                  ` : ''}
                  <button type="button" class="danger-button" data-action="delete-shopping-item" data-shopping-id="${item.id}" title="Aus Einkaufsliste löschen" aria-label="Aus Einkaufsliste löschen" style="padding: 0.35rem 0.6rem; font-size: 0.85rem; border-radius: 0.4rem; line-height: 1;">
                    ✕
                  </button>
                </div>
              </div>
            `;
          }).join('') : `
            <div class="empty-state" style="text-align: center; padding: 2.5rem 1rem; color: var(--color-text-muted, #6b7280); background: var(--color-surface, #fff); border-radius: 0.9rem; border: 1px dashed var(--color-surface-border, #e5e7eb);">
              <p style="font-size: 1.1rem; font-weight: 500; margin-bottom: 0.5rem; color: var(--color-text, #1f2937);">🛒 Deine Einkaufsliste ist leer</p>
              <p style="margin: 0; font-size: 0.9rem;">
                Schalte oben auf <strong>Vorratskammer</strong> um und klicke bei beliebigen Zutaten auf <strong>+ 🛒</strong>, oder tippe oben direkt Artikel ein.
              </p>
            </div>
          `}
        </div>
      </div>
    `;
    return;
  }

  // Vorratskammer view
  const ingredients = getAllIngredients();
  const allChecked = ingredients.length > 0 && ingredients.every((ingredient) => state.inventory[ingredient] !== false);
  const missingIngredients = ingredients.filter((ing) => state.inventory[ing] === false);

  const shoppingItemsByName = new Map(
    (state.shoppingList || []).map(item => [item.name.toLowerCase().trim(), item])
  );

  tabContentElement.innerHTML = `
    ${subNavHtml}
    <div class="inventory-view-container">
      <div class="section-title" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem;">
        <h3 style="margin: 0;">Vorratskammer</h3>
        ${missingIngredients.length > 0 ? `
          <button type="button" class="secondary-button" data-action="add-missing-to-shopping-list" style="font-size: 0.85rem; padding: 0.4rem 0.75rem;">
            🛒 Fehlende auf Einkaufsliste (${missingIngredients.length})
          </button>
        ` : ''}
      </div>

      ${ingredients.length ? `
      <div class="inventory-list" style="margin-bottom: 1rem; padding-bottom: 0.75rem; border-bottom: 1px solid var(--color-surface-border, #ccc);">
        <div class="inventory-item" style="display: flex; align-items: center; justify-content: space-between;">
          <label class="inventory-item-label" style="display: flex; align-items: center; gap: 0.55rem; cursor: pointer; flex: 1; margin: 0;">
            <input type="checkbox" data-action="toggle-all-ingredients" ${allChecked ? 'checked' : ''} />
            <span><strong>Alle auswählen</strong></span>
          </label>
        </div>
      </div>
      ` : ''}

      <div class="inventory-list">
        ${ingredients.length ? ingredients.map((ingredient) => {
          const isAvailable = state.inventory[ingredient] !== false;
          const shoppingItem = shoppingItemsByName.get(ingredient.toLowerCase().trim());
          const isOnListAndOpen = Boolean(shoppingItem && !shoppingItem.checked);
          const isOnListChecked = Boolean(shoppingItem && shoppingItem.checked);

          return `
            <div class="inventory-item" style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;">
              <label class="inventory-item-label" style="display: flex; align-items: center; gap: 0.55rem; cursor: pointer; flex: 1; min-width: 0; margin: 0;">
                <input type="checkbox" data-ingredient="${ingredient}" ${isAvailable ? 'checked' : ''} />
                <span style="${!isAvailable ? 'color: var(--color-text-muted, #6b7280);' : ''}">${escapeHtml(ingredient)}</span>
              </label>
              <button type="button" 
                      class="inventory-add-shopping-btn ${isOnListAndOpen ? 'is-on-list' : ''}" 
                      data-action="add-ingredient-to-shopping-list" 
                      data-ingredient="${escapeHtml(ingredient)}"
                      title="${isOnListAndOpen ? 'Bereits auf der Einkaufsliste' : isOnListChecked ? 'Bereits erledigt auf Liste (klicken zum erneuten Hinzufügen)' : 'Auf Einkaufsliste setzen'}">
                ${isOnListAndOpen ? '✓ Auf Liste' : '+ 🛒'}
              </button>
            </div>
          `;
        }).join('') : '<p class="empty-state">Noch keine Zutaten vorhanden.</p>'}
      </div>
    </div>
  `;
}

async function handleAddIngredientToShoppingList(ingredientName) {
  const normalized = String(ingredientName || '').trim();
  if (!normalized) return;

  const barId = state.config?.barId || state.barKey;
  const existing = (state.shoppingList || []).find(
    (item) => String(item.name || '').toLowerCase().trim() === normalized.toLowerCase()
  );

  if (existing) {
    if (existing.checked) {
      await updateShoppingListItem(barId, existing.id, { checked: false });
    }
  } else {
    await addShoppingListItem(barId, { name: normalized, checked: false });
  }
}

async function handleAddMissingToShoppingList() {
  const ingredients = getAllIngredients();
  const missing = ingredients.filter((ing) => state.inventory[ing] === false);
  const barId = state.config?.barId || state.barKey;

  for (const ingredient of missing) {
    const existing = (state.shoppingList || []).find(
      (item) => String(item.name || '').toLowerCase().trim() === ingredient.toLowerCase().trim()
    );
    if (!existing) {
      await addShoppingListItem(barId, { name: ingredient, checked: false });
    } else if (existing.checked) {
      await updateShoppingListItem(barId, existing.id, { checked: false });
    }
  }
}

async function handleClearCheckedShoppingItems() {
  const checkedItems = (state.shoppingList || []).filter((item) => item.checked);
  if (!checkedItems.length) return;

  const confirmed = window.confirm(`Möchtest du ${checkedItems.length} erledigte(n) Artikel wirklich aus der Liste entfernen?`);
  if (!confirmed) return;

  const barId = state.config?.barId || state.barKey;
  for (const item of checkedItems) {
    await deleteShoppingListItem(barId, item.id);
  }
}

async function addIngredientToInventory(ingredientName) {
  const normalizedIngredient = String(ingredientName || '').trim();
  if (!normalizedIngredient) {
    return;
  }

  const nextInventoryState = {
    ...state.inventory,
    [normalizedIngredient]: true,
  };
  state.inventory = nextInventoryState;

  try {
    await updateInventory(state.config?.barId || state.barKey, {
      [normalizedIngredient]: true,
    });
  } catch (error) {
    console.error('Zutat konnte nicht in Firebase gespeichert werden.', error);
    alert('Zutat konnte nicht in Firebase gespeichert werden.');
  }
}

async function syncIngredientsToInventory(ingredientNames) {
  const normalizedIngredients = Array.from(new Set(
    (ingredientNames || [])
      .map((ingredient) => {
        if (typeof ingredient === 'string') {
          return ingredient.trim();
        }

        if (ingredient && typeof ingredient === 'object') {
          return String(ingredient.name || '').trim();
        }

        return '';
      })
      .filter(Boolean)
  ));

  if (!normalizedIngredients.length) {
    return;
  }

  const inventoryPatch = normalizedIngredients.reduce((result, ingredient) => {
    result[ingredient] = true;
    return result;
  }, {});

  state.inventory = {
    ...state.inventory,
    ...inventoryPatch,
  };

  try {
    await updateInventory(state.config?.barId || state.barKey, inventoryPatch);
  } catch (error) {
    console.error('Zutaten konnten nicht in Firebase gespeichert werden.', error);
    alert('Zutaten konnten nicht in Firebase gespeichert werden.');
  }
}

async function pruneUnusedIngredients() {
  const usedIngredients = Array.from(new Set(
    state.cocktails.flatMap((cocktail) => getIngredientNameList(cocktail))
  )).filter(Boolean);

  const inventoryPatch = Object.keys(state.inventory || {}).reduce((result, ingredient) => {
    if (!usedIngredients.includes(ingredient)) {
      result[ingredient] = null;
    }
    return result;
  }, {});

  if (!Object.keys(inventoryPatch).length) {
    return;
  }

  state.inventory = Object.fromEntries(
    Object.entries(state.inventory || {}).filter(([ingredient]) => usedIngredients.includes(ingredient))
  );

  try {
    await updateInventory(state.config?.barId || state.barKey, inventoryPatch);
  } catch (error) {
    console.error('Nicht verwendete Zutaten konnten nicht bereinigt werden.', error);
    alert('Nicht verwendete Zutaten konnten nicht bereinigt werden.');
  }
}

function getOrderStatusLabel(order) {
  if (order?.status === 'done') {
    return 'Fertig';
  }

  if (order?.status === 'in_progress') {
    return 'In Bearbeitung';
  }

  return 'Offen';
}

function attachOrderImage(selectedOrder) {
  const detailPanel = tabContentElement?.querySelector('.order-detail-panel');
  if (!detailPanel) {
    return;
  }

  const imageHost = detailPanel.querySelector('[data-order-image-host]');
  if (!imageHost) {
    return;
  }

  const firstItem = Array.isArray(selectedOrder?.items) ? selectedOrder.items[0] : null;
  const cocktail = state.cocktails.find((item) => item.id === firstItem?.id) || null;

  if (!cocktail) {
    imageHost.innerHTML = '';
    return;
  }

  const barId = state.config?.barId || state.barKey;
  const slug = generateCocktailId(cocktail.name || cocktail.id || 'cocktail');
  const localImagePath = `./config/images/${barId}/${slug}.png`;

  const renderImg = (src) => {
    imageHost.innerHTML = `<img src="${src}" class="editor-image" alt="${(cocktail.name || 'Cocktail').replace(/"/g, '&quot;')}" onerror="this.style.display='none';" />`;
  };

  if (cocktail.hasImage || cocktail.image) {
    if (imageCache.has(cocktail.id)) {
      renderImg(imageCache.get(cocktail.id));
      return;
    }
    fetchCocktailImage(barId, cocktail.id).then((dataUrl) => {
      if (dataUrl) {
        imageCache.set(cocktail.id, dataUrl);
        renderImg(dataUrl);
      } else {
        renderImg(localImagePath);
      }
    }).catch(() => renderImg(localImagePath));
  } else {
    renderImg(localImagePath);
  }
}

function renderOrdersTab() {
  if (!state.orders.length) {
    state.selectedOrderId = null;
  } else if (!state.orders.some((order) => order.id === state.selectedOrderId)) {
    state.selectedOrderId = state.orders[0].id;
  }

  const selectedOrder = state.orders.find((order) => order.id === state.selectedOrderId) || null;
  const firstItem = Array.isArray(selectedOrder?.items) ? selectedOrder.items[0] : null;
  const selectedCocktail = firstItem
    ? state.cocktails.find((cocktail) => cocktail.id === firstItem.id) || null
    : null;

  const activeEvent = state.events.find((e) => e.status === 'active');

  tabContentElement.innerHTML = `
    <div class="section-title">
      <h3>Bestellungen</h3>
      <span>${state.orders.length}</span>
    </div>
    <div style="margin-bottom: 1rem;">
      ${activeEvent ? `
        <div class="editor-row" style="background: var(--surface-2, #f5f5f5); padding: 1rem; border-radius: 8px;">
          <p style="margin: 0 0 0.5rem 0;"><strong>Aktives Event:</strong> Gestartet am ${new Date(activeEvent.createdAt).toLocaleString('de-DE')}</p>
          <button class="danger-button" data-action="end-event" data-id="${activeEvent.id}" type="button">Event beenden</button>
        </div>
      ` : `
        <button class="primary-button" data-action="start-event" type="button">Neues Event starten</button>
      `}
    </div>
    <div class="order-layout">
      <div class="cocktail-list" aria-label="Bestell-Liste">
        ${state.orders.length ? state.orders.map((order) => `
          <button class="cocktail-list-item ${selectedOrder?.id === order.id ? 'active' : ''}" type="button" data-role="select-order" data-id="${order.id}">
            <span>${order.guestName || 'Kunde'}</span>
            <span class="badge">${getOrderStatusLabel(order)}</span>
          </button>
        `).join('') : '<p class="empty-state">Noch keine Bestellungen.</p>'}
      </div>
      <div class="order-detail-panel">
        ${selectedOrder ? `
          <div class="order-card">
            <div class="order-detail-header">
              <div>
                <strong>${escapeHtml(selectedOrder.guestName || 'Kunde')}</strong>
                <div>${escapeHtml((selectedOrder.items || []).map((item) => item.name).join(', '))}</div>
                <small>${new Date(selectedOrder.createdAt).toLocaleString('de-DE')}</small>
              </div>
              <span class="badge">${getOrderStatusLabel(selectedOrder)}</span>
            </div>
            ${selectedCocktail ? `
              <div class="order-detail-main">
                <div class="editor-image-column">
                  <div class="order-image-host" data-order-image-host></div>
                </div>
                <div class="order-detail-content">
                  <h4>${escapeHtml(selectedCocktail.name || 'Cocktail')}</h4>
                  <p>${escapeHtml(selectedCocktail.description || `Ein ${getCocktailStrengthLabel(selectedCocktail).toLowerCase()}er Cocktail.`)}</p>
                  <p><strong>Rezept:</strong></p>
                  <div>${getIngredientDisplayEntries(selectedCocktail).length ? getIngredientDisplayEntries(selectedCocktail).map((entry) => `<div>${escapeHtml(entry)}</div>`).join('') : '<div>Keine Angaben</div>'}</div>
                  ${selectedCocktail.comment ? `<p><strong>Kommentar:</strong> ${escapeHtml(selectedCocktail.comment)}</p>` : ''}
                </div>
              </div>
            ` : '<p class="empty-state">Zu dieser Bestellung ist kein Cocktail mehr verfügbar.</p>'}
            <div class="order-actions">
              ${selectedOrder.status !== 'done' && selectedOrder.status !== 'in_progress' ? `
              <button class="primary-button" data-action="progress-order" data-id="${selectedOrder.id}" type="button">In Bearbeitung</button>
              ` : ''}
              ${selectedOrder.status === 'in_progress' ? `
              <button class="primary-button" data-action="finish-order" data-id="${selectedOrder.id}" type="button">Fertig</button>
              ` : ''}
              <button class="danger-button" data-action="delete-order" data-id="${selectedOrder.id}" type="button">Entfernen</button>
            </div>
          </div>
        ` : '<p class="empty-state">Noch keine Bestellungen.</p>'}
      </div>
    </div>
  `;

  attachOrderImage(selectedOrder);
}

function renderContent(options = {}) {
  if (!tabContentElement) {
    return;
  }

  if (state.activeTab === 'cocktails') {
    renderCocktailsTab(options);
  } else if (state.activeTab === 'inventory') {
    renderInventoryTab();
  } else if (state.activeTab === 'orders') {
    renderOrdersTab();
  } else if (state.activeTab === 'filterdefinitions') {
    renderMuseumFilterDefinitionsTab();
  } else if (state.activeTab === 'events') {
    renderMuseumEventsTab();
  } else if (state.activeTab === 'archive') {
    renderMuseumArchiveTab(options);
  } else if (state.activeTab === 'cocktaildb') {
    // Nicht neu rendern, sonst gehen Eingabe und Ergebnis bei jedem Firebase-Update verloren
    if (!tabContentElement.querySelector('#cocktaildb-form')) {
      const glassTab = (state.config?.museum?.customTabs || []).find((tab) => tab.id === 'glaeser');
      mountCocktailDbTab(tabContentElement, {
        glasses: glassTab?.items || [],
        onOpenGlass: (glassId) => {
          state.museumSelectedCustomItemId = glassId;
          setActiveTab(`custom-${glassTab.id}`);
        },
      });
    }
  } else if (state.activeTab.startsWith('custom-')) {
    renderMuseumCustomTab();
  }
}

function bindTabEvents() {
  tabButtons.forEach((button) => {
    button.addEventListener('click', () => setActiveTab(button.dataset.tab));
  });
}



async function updateCocktailInFirebase(cocktailId, patch) {
  const cocktail = state.cocktails.find((item) => item.id === cocktailId);
  if (!cocktail) {
    return;
  }

  const updatedCocktail = {
    ...cocktail,
    ...patch,
  };

  state.cocktails = state.cocktails.map((item) => (item.id === cocktailId ? updatedCocktail : item));
  try {
    await updateCocktail(state.config?.barId || state.barKey, cocktailId, updatedCocktail);
  } catch (error) {
    console.error('Cocktail konnte nicht gespeichert werden.', error);
  }
}

function bindContentEvents() {
  let draggedRow = null;

  tabContentElement.addEventListener('dragstart', (event) => {
    const row = event.target.closest('.ingredient-row');
    if (row && event.target.hasAttribute('draggable')) {
      draggedRow = row;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', '');
      setTimeout(() => row.style.opacity = '0.5', 0);
    }
  });

  tabContentElement.addEventListener('dragover', (event) => {
    if (!draggedRow) return;
    event.preventDefault();

    const list = event.target.closest('[data-ingredient-list]');
    if (!list) return;

    const targetRow = event.target.closest('.ingredient-row');
    if (targetRow && targetRow !== draggedRow) {
      const rect = targetRow.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      if (event.clientY < mid) {
        list.insertBefore(draggedRow, targetRow);
      } else {
        list.insertBefore(draggedRow, targetRow.nextSibling);
      }
    }
  });

  tabContentElement.addEventListener('dragend', (event) => {
    if (draggedRow) {
      draggedRow.style.opacity = '';
      const card = draggedRow.closest('.editor-card');
      if (card) {
        card.classList.add('is-dirty');
      }
      draggedRow = null;
    }
  });

  tabContentElement.addEventListener('input', (event) => {
    const target = event.target;
    const card = target.closest('.editor-card');

    if (!card) {
      return;
    }

    card.classList.add('is-dirty');
  });

  tabContentElement.addEventListener('change', async (event) => {
    const target = event.target;
    const card = target.closest('.editor-card');

    if (card) {
      card.classList.add('is-dirty');
      return;
    }

    if (target.dataset.action === 'toggle-all-ingredients') {
      const isChecked = target.checked;
      const checkboxes = tabContentElement.querySelectorAll('[data-ingredient]');
      const patch = {};

      checkboxes.forEach((cb) => {
        cb.checked = isChecked;
        const ingredient = cb.dataset.ingredient;
        state.inventory[ingredient] = isChecked;
        patch[ingredient] = isChecked;
      });

      try {
        await updateInventory(state.config?.barId || state.barKey, patch);
      } catch (error) {
        console.error('Inventar konnte nicht gespeichert werden.', error);
        alert('Inventar konnte nicht gespeichert werden.');
      }
      return;
    }

    if (target.dataset.action === 'toggle-shopping-item') {
      const shoppingId = target.dataset.shoppingId;
      const itemName = target.dataset.name;
      const isChecked = target.checked;
      const barId = state.config?.barId || state.barKey;

      try {
        await updateShoppingListItem(barId, shoppingId, { checked: isChecked });

        if (isChecked && itemName) {
          if (state.inventory[itemName] !== true) {
            state.inventory = {
              ...state.inventory,
              [itemName]: true,
            };
            await updateInventory(barId, { [itemName]: true });
          }
        }
      } catch (error) {
        console.error('Einkaufslisten-Status konnte nicht aktualisiert werden.', error);
        alert('Eintrag konnte nicht aktualisiert werden.');
      }
      return;
    }

    if (target.dataset.ingredient) {
      const nextInventoryState = {
        ...state.inventory,
        [target.dataset.ingredient]: target.checked,
      };
      state.inventory = nextInventoryState;

      const selectAllCb = tabContentElement.querySelector('[data-action="toggle-all-ingredients"]');
      if (selectAllCb) {
        const checkboxes = Array.from(tabContentElement.querySelectorAll('[data-ingredient]'));
        selectAllCb.checked = checkboxes.every(cb => cb.checked);
      }

      try {
        await updateInventory(state.config?.barId || state.barKey, {
          [target.dataset.ingredient]: target.checked,
        });
      } catch (error) {
        console.error('Inventar konnte nicht gespeichert werden.', error);
        alert('Inventar konnte nicht gespeichert werden.');
      }
    }
  });

  tabContentElement.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.id === 'shopping-item-input') {
      event.preventDefault();
      const addBtn = tabContentElement.querySelector('[data-action="add-custom-shopping-item"]');
      if (addBtn) {
        addBtn.click();
      }
    }
  });

  tabContentElement.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) {
      return;
    }

    if (button.dataset.role === 'select-museum-filter') {
      state.museumSelectedFilterKey = button.dataset.id;
      renderContent();
      return;
    }

    if (button.dataset.role === 'select-museum-custom-item') {
      state.museumSelectedCustomItemId = button.dataset.id;
      renderContent();
      return;
    }

    if (isMuseumView && button.dataset.role === 'select-archive-cocktail') {
      state.museumArchiveSelectedCocktailId = button.dataset.id;
      renderContent();
      return;
    }

    if (button.id === 'add-cocktail') {
      return;
    }

    if (button.dataset.role === 'select-cocktail') {
      state.selectedCocktailId = button.dataset.id;
      renderContent();
      return;
    }

    if (button.dataset.action === 'switch-inventory-subview') {
      state.inventorySubView = button.dataset.subview;
      renderContent();
      return;
    }

    if (button.dataset.action === 'add-ingredient-to-shopping-list') {
      const ingredient = button.dataset.ingredient;
      try {
        await handleAddIngredientToShoppingList(ingredient);
      } catch (error) {
        console.error('Konnte nicht zur Einkaufsliste hinzugefügt werden.', error);
        alert('Konnte nicht zur Einkaufsliste hinzugefügt werden.');
      }
      return;
    }

    if (button.dataset.action === 'add-missing-to-shopping-list') {
      try {
        await handleAddMissingToShoppingList();
      } catch (error) {
        console.error('Fehlende Zutaten konnten nicht hinzugefügt werden.', error);
      }
      return;
    }

    if (button.dataset.action === 'add-custom-shopping-item') {
      const input = tabContentElement.querySelector('#shopping-item-input');
      const val = input?.value.trim();
      if (!val) return;
      try {
        await handleAddIngredientToShoppingList(val);
        input.value = '';
      } catch (error) {
        console.error('Artikel konnte nicht hinzugefügt werden.', error);
      }
      return;
    }

    if (button.dataset.action === 'delete-shopping-item') {
      const shoppingId = button.dataset.shoppingId;
      const barId = state.config?.barId || state.barKey;
      try {
        await deleteShoppingListItem(barId, shoppingId);
      } catch (error) {
        console.error('Eintrag konnte nicht gelöscht werden.', error);
        alert('Eintrag konnte nicht gelöscht werden.');
      }
      return;
    }

    if (button.dataset.action === 'clear-checked-shopping-items') {
      try {
        await handleClearCheckedShoppingItems();
      } catch (error) {
        console.error('Erledigte Einträge konnten nicht gelöscht werden.', error);
      }
      return;
    }

    if (button.dataset.role === 'select-order') {
      state.selectedOrderId = button.dataset.id;
      renderContent();
      return;
    }

    if (button.dataset.action === 'save') {
      const card = button.closest('.editor-card');
      const cocktailId = card?.dataset.cocktailId;
      if (!cocktailId || !card) {
        return;
      }

      const nameInput = card.querySelector('[data-field="name"]');
      const commentInput = card.querySelector('[data-field="comment"]');
      const dailyInput = card.querySelector('[data-field="daily"]');
      const notAvailableInput = card.querySelector('[data-field="notAvailable"]');
      const strengthInput = card.querySelector('[data-field="strength"]');
      const ingredientRows = Array.from(card.querySelectorAll('[data-ingredient-index]'));

      const ingredients = ingredientRows
        .map((row) => {
          const name = row.querySelector('[data-field="ingredient-name"]')?.value?.trim() || '';
          const detailValue = row.querySelector('[data-field="ingredient-detail"]')?.value?.trim() || '';
          const { amount, unit } = parseIngredientDetail(detailValue);

          if (!name && !amount && !unit) {
            return null;
          }

          return { name, amount, unit };
        })
        .filter(Boolean);

      const patch = {
        name: nameInput?.value.trim() || 'Neuer Cocktail',
        id: generateCocktailId(nameInput?.value || 'Neuer Cocktail'),
        ingredients,
        properties: cocktailPropertyOptions.filter((property) => card.querySelector(`[data-property="${property}"]`)?.checked),
        daily: dailyInput?.checked || false,
        notAvailable: notAvailableInput?.checked || false,
        strength: normalizeStrength(strengthInput?.value),
        comment: commentInput?.value.trim() || '',
      };

      try {
        await syncIngredientsToInventory(patch.ingredients);
        await updateCocktailInFirebase(cocktailId, patch);
        card.classList.remove('is-dirty');
      } catch (error) {
        console.error('Cocktail konnte nicht gespeichert werden.', error);
        alert('Cocktail konnte nicht gespeichert werden.');
      }
      return;
    }

    if (button.dataset.action === 'add-ingredient') {
      const card = button.closest('.editor-card');
      if (!card) {
        return;
      }

      const list = card.querySelector('[data-ingredient-list]');
      if (!list) {
        return;
      }

      const currentRows = list.querySelectorAll('[data-ingredient-index]');
      const nextIndex = currentRows.length;
      const rowMarkup = `
        <div class="ingredient-row" data-ingredient-index="${nextIndex}" draggable="true" style="display: flex; flex-wrap: nowrap; align-items: center; gap: 0.5rem; width: 100%; max-width: 100%; margin-bottom: 0.5rem;">
          <span class="drag-handle" style="cursor: grab; user-select: none; display: flex; align-items: center; justify-content: center; color: var(--text-muted, #888); flex: 1; min-width: 0; width: 0;" title="Verschieben">☰</span>
          <input type="text" data-field="ingredient-name" value="" placeholder="Name" style="flex: 5; min-width: 0; width: 0;" />
          <input type="text" data-field="ingredient-detail" value="" placeholder="Menge / Einheit" style="flex: 2; min-width: 0; width: 0;" />
          <button class="danger-button" data-action="remove-ingredient" type="button" style="flex: 2; min-width: 0; width: 0; padding: 0.5rem 0;">×</button>
        </div>
      `;

      const addButton = list.querySelector('[data-action="add-ingredient"]');
      if (addButton) {
        addButton.insertAdjacentHTML('beforebegin', rowMarkup);
      } else {
        list.insertAdjacentHTML('beforeend', rowMarkup);
      }
      card.classList.add('is-dirty');
      return;
    }

    if (button.dataset.action === 'remove-ingredient') {
      const row = button.closest('[data-ingredient-index]');
      if (row) {
        row.remove();
        const card = button.closest('.editor-card');
        if (card) {
          card.classList.add('is-dirty');
        }
      }
      return;
    }

    if (button.dataset.action === 'remove') {
      const cocktailId = button.dataset.id;
      const targetCocktail = state.cocktails.find((cocktail) => cocktail.id === cocktailId);
      if (!targetCocktail) {
        return;
      }

      const confirmed = window.confirm(`Cocktail „${targetCocktail.name || 'Unbenannter Cocktail'}“ wirklich entfernen?`);
      if (!confirmed) {
        return;
      }

      try {
        await deleteCocktail(state.config?.barId || state.barKey, cocktailId);
        state.cocktails = state.cocktails.filter((cocktail) => cocktail.id !== cocktailId);
        await pruneUnusedIngredients();
        renderContent();
      } catch (error) {
        console.error('Cocktail konnte nicht gelöscht werden.', error);
        alert('Cocktail konnte nicht gelöscht werden.');
      }
      return;
    }

    if (button.dataset.action === 'upload-image') {
      const card = button.closest('.editor-card');
      if (!card) return;
      const fileInput = card.querySelector('.image-upload-input');
      if (!fileInput) return;

      fileInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        button.disabled = true;
        button.textContent = 'Lädt...';

        try {
          button.textContent = 'Komprimiere...';
          const cocktailId = card.dataset.cocktailId;
          const barId = state.config?.barId || state.barKey;
          const compressedDataUrl = await compressImageToWebP(file, 600, 0.8);
          button.textContent = 'Speichere...';
          await saveCocktailImage(barId, cocktailId, compressedDataUrl);
          imageCache.set(cocktailId, compressedDataUrl);
          await updateCocktailInFirebase(cocktailId, { hasImage: true, imageUpdatedAt: Date.now(), image: null });
          renderContent();
        } catch (error) {
          console.error('Bild-Upload fehlgeschlagen.', error);
          alert('Bild-Upload fehlgeschlagen: ' + (error.message || 'Unbekannter Fehler'));
        } finally {
          button.disabled = false;
          button.textContent = 'Bild hochladen';
          fileInput.value = '';
        }
      };

      fileInput.click();
      return;
    }

    if (button.dataset.action === 'remove-image') {
      const card = button.closest('.editor-card');
      const cocktailId = card?.dataset.cocktailId;
      if (!cocktailId) return;

      const confirmed = window.confirm('Bisheriges Bild wirklich entfernen?');
      if (!confirmed) return;

      const barId = state.config?.barId || state.barKey;
      try {
        await deleteCocktailImage(barId, cocktailId);
        imageCache.delete(cocktailId);
        await updateCocktailInFirebase(cocktailId, { hasImage: false, imageUpdatedAt: null, image: null });
        renderContent();
      } catch (error) {
        console.error('Bild konnte nicht entfernt werden.', error);
        alert('Bild konnte nicht entfernt werden.');
      }
      return;
    }

    if (button.dataset.action === 'progress-order') {
      const orderId = button.dataset.id;
      const targetOrder = state.orders.find((order) => order.id === orderId);
      if (!targetOrder) {
        return;
      }

      const confirmed = window.confirm(`Bestellung von ${targetOrder.guestName || 'Kunde'} in Bearbeitung setzen?`);
      if (!confirmed) {
        return;
      }

      try {
        await updateOrder(state.config?.barId || state.barKey, orderId, { ...targetOrder, status: 'in_progress' });
      } catch (error) {
        console.error('Bestellung konnte nicht aktualisiert werden.', error);
        alert('Bestellung konnte nicht aktualisiert werden.');
      }
      return;
    }

    if (button.dataset.action === 'finish-order') {
      const orderId = button.dataset.id;
      const targetOrder = state.orders.find((order) => order.id === orderId);
      if (!targetOrder) {
        return;
      }

      const confirmed = window.confirm(`Bestellung von ${targetOrder.guestName || 'Kunde'} als fertig markieren?`);
      if (!confirmed) {
        return;
      }

      try {
        await updateOrder(state.config?.barId || state.barKey, orderId, { ...targetOrder, status: 'done' });

        // Check for active event to increment statistics
        const activeEvent = state.events.find((e) => e.status === 'active');
        if (activeEvent) {
          const stats = activeEvent.statistics || {};
          (targetOrder.items || []).forEach(item => {
            if (item.id) {
              stats[item.id] = (stats[item.id] || 0) + 1;
            }
          });
          await updateEvent(state.config?.barId || state.barKey, activeEvent.id, { statistics: stats });
        }
      } catch (error) {
        console.error('Bestellung konnte nicht aktualisiert werden.', error);
        alert('Bestellung konnte nicht aktualisiert werden.');
      }
      return;
    }

    if (button.dataset.action === 'start-event') {
      const confirmed = window.confirm('Möchtest du ein neues Event starten? Alle fertiggestellten Cocktails werden von nun an gezählt.');
      if (!confirmed) return;

      try {
        await addEvent(state.config?.barId || state.barKey, {
          status: 'active',
          statistics: {}
        });
      } catch (error) {
        console.error('Event konnte nicht gestartet werden.', error);
        alert('Event konnte nicht gestartet werden.');
      }
      return;
    }

    if (button.dataset.action === 'end-event') {
      const eventId = button.dataset.id;
      const targetEvent = state.events.find((e) => e.id === eventId);
      if (!targetEvent) return;

      const eventName = window.prompt('Event wirklich beenden? Bitte gib einen Namen für das Event ein (optional):', `Event vom ${new Date().toLocaleDateString('de-DE')}`);
      if (eventName === null) return; // Abgebrochen

      try {
        await updateEvent(state.config?.barId || state.barKey, eventId, {
          status: 'completed',
          name: eventName.trim() || `Event vom ${new Date().toLocaleDateString('de-DE')}`,
          endTime: new Date().toISOString()
        });
      } catch (error) {
        console.error('Event konnte nicht beendet werden.', error);
        alert('Event konnte nicht beendet werden.');
      }
      return;
    }

    if (button.dataset.action === 'delete-order') {
      const orderId = button.dataset.id;
      const targetOrder = state.orders.find((order) => order.id === orderId);
      if (!targetOrder) {
        return;
      }

      const confirmed = window.confirm(`Bestellung von ${targetOrder.guestName || 'Kunde'} wirklich entfernen?`);
      if (!confirmed) {
        return;
      }

      try {
        await deleteOrder(state.config?.barId || state.barKey, orderId);
      } catch (error) {
        console.error('Bestellung konnte nicht entfernt werden.', error);
        alert('Bestellung konnte nicht entfernt werden.');
      }
    }
  });
}

async function init() {
  const nextBarKey = parseBarKey();
  state.barKey = nextBarKey;

  try {
    state.config = await loadConfig(state.barKey);
  } catch (error) {
    if (barStatusElement) {
      barStatusElement.textContent = error.message;
    }
    return;
  }

  createFirebaseClient(state.config);

  const guestUrl = getGuestViewUrl();
  const barUrl = getBarViewUrl();

  if (guestLink) {
    guestLink.textContent = 'Gäste-Ansicht';
    guestLink.href = guestUrl.toString();
  }

  if (museumGuestLink) {
    museumGuestLink.textContent = 'Gäste-Ansicht';
    museumGuestLink.href = guestUrl.toString();
  }

  if (barLink) {
    barLink.textContent = isMuseumView ? 'Bar-Ansicht' : 'Gäste-Ansicht';
    barLink.href = isMuseumView ? barUrl.toString() : guestUrl.toString();
  }

  if (barNameElement) {
    barNameElement.textContent = isMuseumView ? (state.config.barName || 'Cocktail Bar') : (state.config.barName || 'Cocktail Bar');
  }

  if (barStatusElement) {
    barStatusElement.textContent = isMuseumView
      ? `${state.config.barName || 'Cocktail Bar'} · ${state.config.isOpen === false ? 'Bar-Museum geschlossen' : 'Bar-Museum geöffnet'}`
      : (state.config.isOpen === false ? 'Bar geschlossen' : 'Bar geöffnet');
  }

  const sessionKey = getStorageKey('access');
  if (!isMuseumView && sessionStorage.getItem(sessionKey) !== 'true') {
    ensureAccess();
    return;
  }

  setAccessState(true);

  try {
    resetBarState();
    loadStoredState();
    state.filterDefinitions = loadFilterDefinitions();
    if (isMuseumView) {
      const tabList = document.querySelector('.tab-list');
      if (tabList) {
        const extraTabs = [
          ...(state.config?.museum?.customTabs || []).map((tab) => ({ id: `custom-${tab.id}`, title: tab.title })),
          { id: 'cocktaildb', title: 'CocktailDB' },
        ];
        extraTabs.forEach(({ id, title }) => {
          const btn = document.createElement('button');
          btn.className = 'tab-button';
          btn.dataset.tab = id;
          btn.type = 'button';
          btn.textContent = title;
          tabList.appendChild(btn);
        });
        tabButtons = Array.from(document.querySelectorAll('.tab-button'));
      }
      state.activeTab = 'filterdefinitions';
      state.museumSelectedFilterKey = getFilterDefinitionKeys()[0] || null;
    }
    bindTabEvents();
    bindContentEvents();

    listenToCocktails(state.config.barId || state.barKey, (cocktails) => {
      state.cocktails = Array.isArray(cocktails) ? cocktails : [];
      renderContent();
    });

    listenToInventory(state.config.barId || state.barKey, (inventory) => {
      state.inventory = inventory && typeof inventory === 'object' ? inventory : {};
      renderContent();
    });

    listenToShoppingList(state.config.barId || state.barKey, (shoppingList) => {
      state.shoppingList = Array.isArray(shoppingList) ? shoppingList : [];
      renderContent();
    });

    listenToOrders(state.config.barId || state.barKey, (orders) => {
      state.orders = Array.isArray(orders) ? orders : [];
      renderContent();
    });

    listenToEvents(state.config.barId || state.barKey, (events) => {
      state.events = Array.isArray(events) ? events : [];
      renderContent();
    });

    renderContent();
  } catch (error) {
    barStatusElement.textContent = error.message;
  }
}

if (unlockButton) {
  unlockButton.addEventListener('click', unlockBar);
}

if (passwordInput) {
  passwordInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      unlockBar();
    }
  });
}

if (emailInput) {
  emailInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      unlockBar();
    }
  });
}

init();
