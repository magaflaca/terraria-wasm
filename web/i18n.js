// English by default, Spanish for Spanish-speaking browsers or time zones; ?lang=en|es overrides.

const SPANISH_TIME_ZONES = new Set([
  'Europe/Madrid', 'Africa/Ceuta', 'Atlantic/Canary',
  'America/Mexico_City', 'America/Cancun', 'America/Merida', 'America/Monterrey', 'America/Matamoros',
  'America/Chihuahua', 'America/Ciudad_Juarez', 'America/Ojinaga', 'America/Mazatlan', 'America/Bahia_Banderas',
  'America/Hermosillo', 'America/Tijuana', 'America/Guatemala', 'America/El_Salvador', 'America/Tegucigalpa',
  'America/Managua', 'America/Costa_Rica', 'America/Panama', 'America/Havana', 'America/Santo_Domingo',
  'America/Puerto_Rico', 'America/Bogota', 'America/Caracas', 'America/Guayaquil', 'Pacific/Galapagos',
  'America/Lima', 'America/La_Paz', 'America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter',
  'America/Asuncion', 'America/Montevideo', 'Africa/Malabo',
]);

function detect() {
  const forced = new URLSearchParams(location.search).get('lang');
  if (forced === 'en' || forced === 'es') return forced;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  if (langs.some((l) => l.toLowerCase().startsWith('es'))) return 'es';
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {}
  if (SPANISH_TIME_ZONES.has(tz) || tz.startsWith('America/Argentina/')) return 'es';
  return 'en';
}

export const lang = detect();

const GAME_CULTURES = ['en-US', 'de-DE', 'it-IT', 'fr-FR', 'es-ES', 'ru-RU', 'zh-Hans', 'pt-BR', 'pl-PL', 'ja-JP', 'ko-KR', 'zh-Hant'];

export function gameCulture() {
  if (lang === 'es') return 'es-ES';
  if (new URLSearchParams(location.search).get('lang') === 'en') return 'en-US';
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en-US'];
  for (const l of langs) {
    const low = l.toLowerCase();
    if (low.startsWith('zh')) return /hant|tw|hk|mo/.test(low) ? 'zh-Hant' : 'zh-Hans';
    const hit = GAME_CULTURES.find((c) => c.slice(0, 2) === low.slice(0, 2));
    if (hit) return hit;
  }
  return 'en-US';
}

const STRINGS = {
  en: {
    title: 'Terraria',
    subtitle: 'v1.4.6.2',
    preparing: 'Getting ready...',
    play: 'Play',
    export: 'Export saves',
    import: 'Import',
    saves: 'Your saves',
    wipe: 'Delete local data',
    wipeTitle: 'Delete local data',
    wipeText: 'Removes the game files downloaded into this browser. They download again the next time you press Play.',
    wipeSaves: 'Also delete my characters, worlds and settings (cannot be undone; export them first)',
    wipeOk: 'Delete',
    wiping: 'Deleting...',
    cancel: 'Cancel',
    needsDownload: 'Press Play to download the game.',
    checkingFiles: (n, total) => `checking stored files: ${n} / ${total}`,
    otherTab: 'The game is already open in another tab.',
    otherTabDetail: 'Close that tab (or this one) and reload: the game can run in one tab at a time.',
    needsUpdate: 'Press Play to update the game files.',
    downloadSize: (size) => `${size} to download, stored in your browser`,
    fullscreenTitle: 'Fullscreen (F11 or Alt+Enter)',
    crashTitle: 'The game stopped',
    reload: 'Reload',
    noIsolation: 'This page is not cross-origin isolated (COOP/COEP): no threads, no game.',
    noOpfs: 'This browser has no Origin Private File System.',
    checking: 'Checking the backpack...',
    installing: 'Mining the game files...',
    updating: 'Updating the game files...',
    filesProgress: (p, mb, rate) => `${p.doneFiles} / ${p.files} files · ${mb(p.doneBytes)} of ${mb(p.total)}${rate}`,
    ready: 'Ready to play.',
    readyDetail: (n) => `${n} game files stored in your browser`,
    booting: 'Waking up the .NET runtime...',
    bootingDetail: 'First time: the browser compiles the game, it can take a moment.',
    tavern: 'Opening the tavern...',
    mounting: 'Mounting storage...',
    entering: 'Entering the world...',
    prepareError: 'Could not prepare the game.',
    imported: (n) => `Imported ${n} files.`,
    importFailed: 'Import failed.',
    storage: (mb) => `${mb} in your browser`,
    noSaves: 'No characters or worlds yet. The Guide is waiting.',
    character: 'CHARACTER',
    world: 'WORLD',
    exported: 'Saves packed into a .zip chest',
    eggFirstSlime: 'First slime popped.',
    eggTenSlimes: 'King Slime heard that.',
    eggFiftySlimes: '50 slimes: free ale.',
    eggSlimes: (n) => `Slimes popped: ${n}`,
    eggBetsy: 'Betsy is not in the mood.',
    eggMug: 'Cheers.',
    eggSun: 'You moved the sun.',
    eggMoon: 'Werewolves are confused.',
    eggParty: 'Party time.',
    eggPartyOver: 'Party is over.',
    keeper: ['ANOTHER ROUND?', 'ON THE HOUSE', 'CHEERS!', 'HANDS OFF THE BARREL', 'BETSY OWES ME', 'FRESH ALE', 'WIPE YOUR BOOTS'],
    keeperBetsy: 'SHE OWES ME GOLD',
    keeperMug: 'ON THE HOUSE',
    keeperParty: 'PARTY!',
    keeperSleep: 'BEDTIME',
    keeperBarrel: 'BIG SCREEN!',
    graphicsLost: 'The browser reset the graphics in the background. Your game was saved.',
    mobileTitle: 'Desktop only, for now',
    mobileAlt: 'Meanwhile, try TerraNet to play with your friends from anywhere in the world.',
    mobileAltButton: 'Try TerraNet',
    mobileText: 'Terraria in the browser needs a keyboard, a mouse and about 1 GB of storage. Open this page on your computer to play.',
    keeperDoor: 'COME ON IN',
    keeperWindow: 'PEEK INSIDE',
    eggBarrel: 'The ale fills the whole screen.',
    eggTree: (n) => (n === 1 ? 'Timber... almost.' : `Trees shaken: ${n}`),
    packsAdded: (n) => `Added ${n}. Reopen the Resource Packs menu to see them.`,
    folderEmpty: 'That folder is empty.',
    folderZipped: (name) => `Downloaded ${name}`,
    tips: [
      'The Tavernkeep is pouring another round of house ale...',
      'Betsy asked for the bill. Nobody dares to collect.',
      'Convincing the Guide not to open the door at night.',
      'Polishing each of the 16,008 game files, one by one.',
      'Hiding Mimics in suspiciously normal chests.',
      'The Merchant raised his prices again. Copper inflation.',
      'Teaching the slimes to hop with style.',
      'Counting fallen stars for tonight.',
      'The Demolitionist asks if anyone has seen his dynamite.',
      'The Nurse charges for healing. The browser does not.',
      'Planting acorns on every free patch of grass.',
      'Reminder: never dig straight down without a rope.',
      'The Eye of Cthulhu is blinking. Very slowly.',
      'Compiling dirt, stone and a bit of copper to WebAssembly.',
      'The Tavernkeep swears there is nothing odd in the ale. Almost nothing.',
      'Your world is saved in the browser. Yes, it really persists.',
      'The Goblin Tinkerer reforged the loading bar. It is "Legendary" now.',
      'The zombies wait patiently for nightfall.',
      'No bunnies were harmed during this loading screen.',
      'The Angler wants another impossible fish. As always.',
      'Making lava a little less treacherous. Just kidding.',
      'Tip: you can pop the background slimes with a click.',
      'Tip: grab the sun (or the moon) and drag it to change the time.',
    ],
  },
  es: {
    title: 'Terraria',
    subtitle: 'v1.4.6.2',
    preparing: 'Preparando...',
    play: 'Jugar',
    export: 'Exportar partidas',
    import: 'Importar',
    saves: 'Tus partidas',
    wipe: 'Borrar datos locales',
    wipeTitle: 'Borrar datos locales',
    wipeText: 'Elimina los archivos del juego descargados en este navegador. Se vuelven a descargar la próxima vez que toques Jugar.',
    wipeSaves: 'Borrar también mis personajes, mundos y ajustes (no se puede deshacer; expórtalos antes)',
    wipeOk: 'Borrar',
    wiping: 'Borrando...',
    cancel: 'Cancelar',
    needsDownload: 'Toca Jugar para descargar el juego.',
    checkingFiles: (n, total) => `revisando archivos guardados: ${n} / ${total}`,
    otherTab: 'El juego ya está abierto en otra pestaña.',
    otherTabDetail: 'Cierra esa pestaña (o esta) y recarga: el juego funciona en una pestaña a la vez.',
    needsUpdate: 'Toca Jugar para actualizar los archivos del juego.',
    downloadSize: (size) => `${size} a descargar, se guardan en el navegador`,
    fullscreenTitle: 'Pantalla completa (F11 o Alt+Enter)',
    crashTitle: 'El juego se detuvo',
    reload: 'Recargar',
    noIsolation: 'La página no está aislada (COOP/COEP): sin hilos no puede correr.',
    noOpfs: 'Este navegador no tiene Origin Private File System.',
    checking: 'Revisando la mochila...',
    installing: 'Minando los archivos del juego...',
    updating: 'Actualizando los archivos del juego...',
    filesProgress: (p, mb, rate) => `${p.doneFiles} / ${p.files} archivos · ${mb(p.doneBytes)} de ${mb(p.total)}${rate}`,
    ready: 'Listo para jugar.',
    readyDetail: (n) => `${n} archivos del juego guardados en el navegador`,
    booting: 'Despertando al runtime de .NET...',
    bootingDetail: 'Primera vez: el navegador compila el juego, puede tardar un poco.',
    tavern: 'Abriendo la taberna...',
    mounting: 'Montando el almacenamiento...',
    entering: 'Entrando al mundo...',
    prepareError: 'Error preparando el juego.',
    imported: (n) => `Importados ${n} archivos.`,
    importFailed: 'No se pudo importar.',
    storage: (mb) => `${mb} en el navegador`,
    noSaves: 'Todavía no hay personajes ni mundos. El Guía te espera.',
    character: 'PERSONAJE',
    world: 'MUNDO',
    exported: 'Partidas empacadas en un cofre .zip',
    eggFirstSlime: 'Primer slime reventado.',
    eggTenSlimes: 'El Rey Slime se enteró.',
    eggFiftySlimes: '50 slimes: cerveza gratis.',
    eggSlimes: (n) => `Slimes reventados: ${n}`,
    eggBetsy: 'Betsy no está de humor.',
    eggMug: 'Salud.',
    eggSun: 'Moviste el sol.',
    eggMoon: 'Lobos confundidos.',
    eggParty: 'Hay fiesta.',
    eggPartyOver: 'Se acabó la fiesta.',
    keeper: ['OTRA RONDA?', 'LA CASA INVITA', 'SALUD!', 'NO TOQUES EL BARRIL', 'BETSY NO PAGA', 'CERVEZA FRESCA', 'LIMPIATE LAS BOTAS'],
    keeperBetsy: 'ESA DEBE LA CUENTA',
    keeperMug: 'LA CASA INVITA',
    keeperParty: 'FIESTA!',
    keeperSleep: 'A DORMIR',
    keeperBarrel: 'PANTALLA GRANDE!',
    graphicsLost: 'El navegador reinició los gráficos en segundo plano. Tu partida se guardó.',
    mobileTitle: 'Por ahora, solo en PC',
    mobileAlt: 'Mientras tanto, prueba TerraNet para jugar con tus amigos desde cualquier parte del mundo.',
    mobileAltButton: 'Probar TerraNet',
    mobileText: 'Terraria en el navegador necesita teclado, mouse y cerca de 1 GB de espacio. Abre esta página desde tu computadora para jugar.',
    keeperDoor: 'PASA, PASA',
    keeperWindow: 'ECHA UN VISTAZO',
    eggBarrel: 'La cerveza llena toda la pantalla.',
    eggTree: (n) => (n === 1 ? 'Casi talas el árbol.' : `Árboles sacudidos: ${n}`),
    packsAdded: (n) => `Agregado: ${n}. Vuelve a abrir el menú de paquetes de recursos para verlos.`,
    folderEmpty: 'Esa carpeta está vacía.',
    folderZipped: (name) => `Descargado ${name}`,
    tips: [
      'El Tabernero está sirviendo otra ronda de cerveza de la casa...',
      'Betsy pidió la cuenta. Nadie se atreve a cobrarle.',
      'Convenciendo al Guía de que no abra la puerta de noche.',
      'Puliendo cada uno de los 16.008 archivos, uno por uno.',
      'Escondiendo Mimics en cofres sospechosamente normales.',
      'El Mercader subió los precios otra vez. Inflación de cobre.',
      'Enseñándole a los slimes a saltar con estilo.',
      'Contando estrellas caídas para esta noche.',
      'El Demoledor pregunta si alguien vio su dinamita.',
      'La Enfermera cobra por curarte. El navegador, no.',
      'Plantando bellotas en cada bloque de pasto libre.',
      'Recordatorio: no cavar hacia abajo sin una cuerda.',
      'El Ojo de Cthulhu está parpadeando. Muy despacio.',
      'Compilando tierra, piedra y un poquito de cobre a WebAssembly.',
      'El Tabernero jura que la cerveza no tiene nada raro. Casi nada.',
      'Tu mundo se guarda en el navegador. Sí, de verdad persiste.',
      'El Duende Chapucero reforjó la barra de carga. Ahora es "legendaria".',
      'Los zombis esperan pacientemente al anochecer.',
      'Ningún conejito fue dañado durante esta carga.',
      'El Pescador quiere otro pez imposible. Como siempre.',
      'Haciendo que la lava sea un poco menos traicionera. No, mentira.',
      'Dato: puedes reventar los slimes de fondo con un clic.',
      'Dato: agarra el sol (o la luna) y arrástralo para cambiar la hora.',
    ],
  },
};

export const t = STRINGS[lang];

export function applyStatic(root = document) {
  document.documentElement.lang = lang;
  document.title = t.title;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t[el.dataset.i18n];
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t[el.dataset.i18nTitle];
}
