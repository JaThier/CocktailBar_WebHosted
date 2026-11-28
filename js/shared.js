/**
 * Shared helpers for the guest and bartender entrypoints.
 * Keep this file limited to cross-cutting data and URL helpers.
 */

export function parseBarKey() {
  const params = new URLSearchParams(window.location.search);
  return params.get('bar') || 'default';
}

function getConfigCandidates(barKey) {
  const pageBaseUrl = new URL('./', window.location.href);

  return [
    `./config/${barKey}.json`,
    `/config/${barKey}.json`,
    new URL(`./config/${barKey}.json`, pageBaseUrl).toString(),
    `./config/default.json`,
    `/config/default.json`,
    new URL('./config/default.json', pageBaseUrl).toString(),
  ];
}

export function normalizeAspectRatio(ratio) {
  if (!ratio) return '9 / 16';
  const str = String(ratio).trim();
  if (str.includes(':')) {
    const parts = str.split(':').map((s) => s.trim());
    return parts.length === 2 && parts[0] && parts[1] ? `${parts[0]} / ${parts[1]}` : str;
  }
  if (str.includes('/')) {
    const parts = str.split('/').map((s) => s.trim());
    return parts.length === 2 && parts[0] && parts[1] ? `${parts[0]} / ${parts[1]}` : str;
  }
  return str;
}

export function applyTheme(config, barKey) {
  if (config.theme) {
    const root = document.documentElement;
    if (config.theme.primary) root.style.setProperty('--color-primary', config.theme.primary);
    if (config.theme.primaryText) root.style.setProperty('--color-primary-text', config.theme.primaryText);
    if (config.theme.secondary) root.style.setProperty('--color-secondary', config.theme.secondary);
    if (config.theme.background) root.style.setProperty('--color-background', config.theme.background);
    if (config.theme.surface) root.style.setProperty('--color-surface', config.theme.surface);
    if (config.theme.secondarySurface) root.style.setProperty('--color-secondary-surface', config.theme.secondarySurface);
    if (config.theme.text) root.style.setProperty('--color-text', config.theme.text);
    if (config.theme.textMuted) root.style.setProperty('--color-text-muted', config.theme.textMuted);
    if (config.theme.border) root.style.setProperty('--color-surface-border', config.theme.border);
    if (config.theme.pantrySurface) root.style.setProperty('--color-pantry-surface', config.theme.pantrySurface);
  }

  // Set cocktail image aspect ratio
  const rawRatio = config.cocktailImageAspectRatio ??
    config.imageAspectRatio ??
    config.theme?.cocktailImageAspectRatio ??
    config.theme?.imageAspectRatio ??
    '9 / 16';
  document.documentElement.style.setProperty('--cocktail-image-aspect-ratio', normalizeAspectRatio(rawRatio));

  // Set background image
  const bgUrl = new URL(`./config/images/${barKey}/background.png`, window.location.href).toString();
  document.documentElement.style.setProperty('--bg-image', `url("${bgUrl}")`);

  // Set logo
  const logo = document.getElementById('bar-logo');
  if (logo) {
    logo.src = `./config/images/${barKey}/logo.png`;
    logo.style.display = 'block';
  }
}

export async function loadConfig(barKey) {
  const candidates = getConfigCandidates(barKey);

  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, { cache: 'no-store' });
      if (response.ok) {
        const config = await response.json();
        if (typeof window !== 'undefined') {
          applyTheme(config, barKey);
        }
        return config;
      }
    } catch (error) {
      console.warn(`Konfiguration konnte nicht geladen werden: ${candidate}`, error);
    }
  }

  throw new Error('Keine Konfiguration gefunden.');
}

export function normalizeCocktailProperties(cocktail) {
  if (!cocktail || !Array.isArray(cocktail.properties)) {
    return [];
  }

  return cocktail.properties
    .filter(Boolean)
    .map((property) => String(property).trim())
    .filter(Boolean);
}

export function getIngredientNames(cocktail) {
  if (!Array.isArray(cocktail?.ingredients)) {
    return [];
  }

  return cocktail.ingredients
    .map((ingredient) => {
      if (typeof ingredient === 'string') {
        return ingredient.trim();
      }

      if (ingredient && typeof ingredient === 'object') {
        return String(ingredient.name || '').trim();
      }

      return '';
    })
    .filter(Boolean);
}

export function sortCocktailsByName(cocktails) {
  return [...(Array.isArray(cocktails) ? cocktails : [])].sort((left, right) => {
    return String(left?.name || '').localeCompare(String(right?.name || ''), 'de', {
      sensitivity: 'base',
    });
  });
}

export function isCocktailAvailable(cocktail, inventory = {}) {
  if (cocktail?.notAvailable) {
    return false;
  }

  const ingredients = getIngredientNames(cocktail);

  if (!ingredients.length) {
    return true;
  }

  return ingredients.every((ingredient) => inventory[ingredient] !== false);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getCocktailImageCandidates(cocktail, barFolder) {
  const baseNames = [];
  const sourceName = cocktail?.name || cocktail?.id || 'cocktail';
  const sourceId = cocktail?.id || 'cocktail';

  [sourceName, sourceId].forEach((value) => {
    const normalized = String(value || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    if (normalized && !baseNames.includes(normalized)) {
      baseNames.push(normalized);
    }
  });

  const localCandidates = baseNames.flatMap((baseName) => [
    `./config/images/${barFolder}/${baseName}.png`,
    `./config/images/${barFolder}/${baseName}.png`,
  ]);

  return cocktail?.image ? [cocktail.image, ...localCandidates] : localCandidates;
}

if (typeof document !== 'undefined') {
  const setupMobileOverlay = () => {
    if (document.getElementById('mobile-close-button')) return;
    const closeButton = document.createElement('button');
    closeButton.id = 'mobile-close-button';
    closeButton.className = 'mobile-close-button';
    closeButton.innerHTML = '&times; Zurück';
    document.body.appendChild(closeButton);

    document.addEventListener('click', (e) => {
      const item = e.target.closest('.cocktail-list-item');
      const isListItem = !!item;
      if (isListItem || e.target.closest('#surprise-button')) {
        document.body.classList.add('overlay-open');
      }

      if (e.target.closest('#mobile-close-button') || e.target.closest('.tab-button') || e.target.closest('.bar-link')) {
        document.body.classList.remove('overlay-open');
      }
    }, { capture: true });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupMobileOverlay);
  } else {
    setupMobileOverlay();
  }
}

export async function compressImageToWebP(file, maxDimension = 600, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}
