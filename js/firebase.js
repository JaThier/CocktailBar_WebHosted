import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-app.js';
import {
  getDatabase,
  ref,
  push,
  set,
  update,
  remove,
  onValue,
  query,
  orderByChild,
  equalTo,
  get,
} from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword
} from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';

let activeFirebaseConfig = null;
let cachedApp = null;
let cachedDatabase = null;
let cachedAuth = null;

function buildClient(config) {
  const firebaseConfig = config?.firebase || config || {};
  const databaseURL = firebaseConfig.databaseURL || '';
  const isConfigured = Boolean(databaseURL);

  if (!isConfigured) {
    return {
      config: firebaseConfig,
      isConfigured: false,
      app: null,
      database: null,
      auth: null,
    };
  }

  if (!cachedApp || cachedApp.options?.databaseURL !== databaseURL) {
    cachedApp = initializeApp(firebaseConfig, `cocktailbar-${databaseURL}`);
    cachedDatabase = getDatabase(cachedApp);
    cachedAuth = getAuth(cachedApp);
  }

  return {
    config: firebaseConfig,
    isConfigured: true,
    app: cachedApp,
    database: cachedDatabase,
    auth: cachedAuth,
  };
}

export function createFirebaseClient(config) {
  activeFirebaseConfig = config?.firebase || config || {};
  return buildClient(activeFirebaseConfig);
}

function getActiveClient() {
  return buildClient(activeFirebaseConfig || {});
}

export async function signInGuest() {
  const client = getActiveClient();
  if (!client.isConfigured || !client.auth) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }
  return signInAnonymously(client.auth);
}

export async function signInBartender(email, password) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.auth) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }
  return signInWithEmailAndPassword(client.auth, email, password);
}

export async function checkAdminAccess(barId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }
  
  // Wir versuchen, /orders ohne Filter zu lesen.
  // Das darf laut Regeln nur der Admin. Schlägt dies fehl, ist der User nicht berechtigt.
  const testRef = ref(client.database, getOrdersPath(barId));
  await get(testRef);
  return true;
}

function getCocktailsPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/cocktails`;
}

export async function addCocktail(barId, cocktailData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const cocktailsRef = ref(client.database, getCocktailsPath(barId));
  const newCocktailRef = push(cocktailsRef);
  const nextCocktail = {
    ...cocktailData,
    id: newCocktailRef.key,
    createdAt: cocktailData?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await set(newCocktailRef, nextCocktail);
  return nextCocktail;
}

export async function updateCocktail(barId, cocktailId, cocktailData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const cocktailRef = ref(client.database, `${getCocktailsPath(barId)}/${encodeURIComponent(cocktailId)}`);
  const nextCocktail = {
    ...cocktailData,
    id: cocktailData?.id || cocktailId,
    updatedAt: new Date().toISOString(),
  };

  await update(cocktailRef, nextCocktail);
  return nextCocktail;
}

export async function deleteCocktail(barId, cocktailId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const cocktailRef = ref(client.database, `${getCocktailsPath(barId)}/${encodeURIComponent(cocktailId)}`);
  await remove(cocktailRef);
}

function getCocktailImagesPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/cocktailImages`;
}

export async function saveCocktailImage(barId, cocktailId, imageData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const imageRef = ref(client.database, `${getCocktailImagesPath(barId)}/${encodeURIComponent(cocktailId)}`);
  await set(imageRef, imageData);
  return imageData;
}

export async function deleteCocktailImage(barId, cocktailId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    return;
  }

  const imageRef = ref(client.database, `${getCocktailImagesPath(barId)}/${encodeURIComponent(cocktailId)}`);
  await remove(imageRef);
  return true;
}

export async function fetchCocktailImage(barId, cocktailId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    return null;
  }

  const imageRef = ref(client.database, `${getCocktailImagesPath(barId)}/${encodeURIComponent(cocktailId)}`);
  const snapshot = await get(imageRef);
  if (snapshot.exists()) {
    return snapshot.val();
  }
  return null;
}


export function listenToCocktails(barId, callback) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    callback([]);
    return () => {};
  }

  const cocktailsRef = ref(client.database, getCocktailsPath(barId));
  return onValue(cocktailsRef, (snapshot) => {
    const cocktails = [];

    if (snapshot.exists()) {
      snapshot.forEach((child) => {
        const cocktail = child.val() || {};
        cocktails.push({
          ...cocktail,
          id: child.key,
        });
      });
    }

    callback(cocktails);
  }, (error) => {
    console.error('Cocktails konnten nicht geladen werden.', error);
    callback([]);
  });
}

function getInventoryPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/inventory`;
}

function getOrdersPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/orders`;
}

export async function updateInventory(barId, inventoryData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const inventoryRef = ref(client.database, getInventoryPath(barId));
  await update(inventoryRef, inventoryData);
  return inventoryData;
}

export function listenToInventory(barId, callback) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    callback({});
    return () => {};
  }

  const inventoryRef = ref(client.database, getInventoryPath(barId));
  return onValue(inventoryRef, (snapshot) => {
    callback(snapshot.exists() ? snapshot.val() || {} : {});
  }, (error) => {
    console.error('Inventardaten konnten nicht geladen werden.', error);
    callback({});
  });
}

export async function addOrder(barId, orderData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const ordersRef = ref(client.database, getOrdersPath(barId));
  const newOrderRef = push(ordersRef);
  const nextOrder = {
    ...orderData,
    id: newOrderRef.key,
    userId: client.auth?.currentUser?.uid || null,
    createdAt: orderData?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: orderData?.status || 'pending',
  };

  await set(newOrderRef, nextOrder);
  return nextOrder;
}

export async function updateOrder(barId, orderId, orderData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const orderRef = ref(client.database, `${getOrdersPath(barId)}/${encodeURIComponent(orderId)}`);
  const nextOrder = {
    ...orderData,
    id: orderData?.id || orderId,
    updatedAt: new Date().toISOString(),
  };

  await update(orderRef, nextOrder);
  return nextOrder;
}

export async function deleteOrder(barId, orderId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const orderRef = ref(client.database, `${getOrdersPath(barId)}/${encodeURIComponent(orderId)}`);
  await remove(orderRef);
}

export function listenToOrders(barId, callback) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    callback([]);
    return () => {};
  }

  const ordersRef = ref(client.database, getOrdersPath(barId));
  let ordersQuery = ordersRef;
  
  if (client.auth?.currentUser && client.auth.currentUser.isAnonymous) {
    ordersQuery = query(ordersRef, orderByChild('userId'), equalTo(client.auth.currentUser.uid));
  }

  return onValue(ordersQuery, (snapshot) => {
    const orders = [];

    if (snapshot.exists()) {
      snapshot.forEach((child) => {
        const order = child.val() || {};
        orders.push({
          ...order,
          id: child.key,
        });
      });
    }

    callback(orders);
  }, (error) => {
    console.error('Bestellungen konnten nicht geladen werden.', error);
    callback([]);
  });
}

function getEventsPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/events`;
}

export async function addEvent(barId, eventData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const eventsRef = ref(client.database, getEventsPath(barId));
  const newEventRef = push(eventsRef);
  const nextEvent = {
    ...eventData,
    id: newEventRef.key,
    createdAt: eventData?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: eventData?.status || 'active',
  };

  await set(newEventRef, nextEvent);
  return nextEvent;
}

export async function updateEvent(barId, eventId, eventData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const eventRef = ref(client.database, `${getEventsPath(barId)}/${encodeURIComponent(eventId)}`);
  const nextEvent = {
    ...eventData,
    id: eventData?.id || eventId,
    updatedAt: new Date().toISOString(),
  };

  await update(eventRef, nextEvent);
  return nextEvent;
}

function getShoppingListPath(barId) {
  const safeBarId = String(barId || 'default').trim() || 'default';
  return `bars/${encodeURIComponent(safeBarId)}/shoppingList`;
}

export function listenToShoppingList(barId, callback) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    callback([]);
    return () => {};
  }

  const listRef = ref(client.database, getShoppingListPath(barId));
  return onValue(listRef, (snapshot) => {
    const items = [];

    if (snapshot.exists()) {
      snapshot.forEach((child) => {
        const item = child.val() || {};
        items.push({
          ...item,
          id: child.key,
        });
      });
    }

    callback(items);
  }, (error) => {
    console.error('Einkaufsliste konnte nicht geladen werden.', error);
    callback([]);
  });
}

export async function addShoppingListItem(barId, itemData) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const listRef = ref(client.database, getShoppingListPath(barId));
  const newItemRef = push(listRef);
  const nextItem = {
    name: String(itemData?.name || '').trim(),
    checked: Boolean(itemData?.checked),
    createdAt: itemData?.createdAt || new Date().toISOString(),
    id: newItemRef.key,
  };

  await set(newItemRef, nextItem);
  return nextItem;
}

export async function updateShoppingListItem(barId, itemId, patch) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const itemRef = ref(client.database, `${getShoppingListPath(barId)}/${encodeURIComponent(itemId)}`);
  await update(itemRef, patch);
  return patch;
}

export async function deleteShoppingListItem(barId, itemId) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    throw new Error('Firebase ist nicht konfiguriert.');
  }

  const itemRef = ref(client.database, `${getShoppingListPath(barId)}/${encodeURIComponent(itemId)}`);
  await remove(itemRef);
  return true;
}

export function listenToEvents(barId, callback) {
  const client = getActiveClient();
  if (!client.isConfigured || !client.database) {
    callback([]);
    return () => {};
  }

  const eventsRef = ref(client.database, getEventsPath(barId));
  return onValue(eventsRef, (snapshot) => {
    const events = [];

    if (snapshot.exists()) {
      snapshot.forEach((child) => {
        const event = child.val() || {};
        events.push({
          ...event,
          id: child.key,
        });
      });
    }

    callback(events);
  }, (error) => {
    console.error('Events konnten nicht geladen werden.', error);
    callback([]);
  });
}
