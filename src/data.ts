import { deviceKey } from './services/session.ts';
import type { Show } from './services/contracts';
import { readRaw, unwrapStored, emitStoreEvent } from './stores/persistence.ts';
export type { Show, Episode } from './services/contracts';
export type { HistoryEntry } from './stores/history';
const asset = (id: string, kind: string) => `/assets/${id}-${kind}.jpg`;
const seedShows: Omit<Show, 'episodes' | 'availableSeasons' | 'visible'>[] = [
  {
    id: 'rick',
    title: 'Рик и Морти',
    originalTitle: 'Rick and Morty',
    year: 2013,
    rating: 9.1,
    genres: ['Анимация', 'Фантастика', 'Комедия'],
    seasons: 7,
    age: '18+',
    poster: asset('rick', 'poster'),
    backdrop: asset('rick', 'backdrop'),
    color: '#b8e986',
    type: 'series',
    tagline: 'Бесконечная вселенная.\nОдин очень плохой план.',
    description:
      'Гениальный учёный, его не очень смелый внук и бесконечное количество способов попасть в неприятности. Пристегнись: законы физики сегодня не работают.',
    duration: 22,
    episodeNames: [
      'Пилот',
      'Пёс-газонокосильщик',
      'Анатомический парк',
      'М. Найт Шьямал-Инопланетяне!',
      'Мисиксы и разрушение',
      'Напиток Рика № 9',
      'Воспитание Газорпазорпа',
      'Риксель № 1',
      'Нужные вещи',
      'Близкие рик-контакты рик-степени',
      'Риксованный бизнес',
    ],
    cast: ['Джастин Ройланд', 'Крис Парнелл', 'Спенсер Грэммер', 'Сара Чок'],
  },
  {
    id: 'ladybug',
    title: 'Леди Баг и Супер-Кот',
    originalTitle: 'Miraculous: Tales of Ladybug & Cat Noir',
    year: 2015,
    rating: 8.2,
    genres: ['Анимация', 'Приключения', 'Семейный'],
    seasons: 5,
    age: '6+',
    poster: asset('ladybug', 'poster'),
    backdrop: asset('ladybug', 'backdrop'),
    color: '#ff435b',
    type: 'series',
    tagline: 'Париж. Любовь.\nИ немного суперсилы.',
    description:
      'Днём Маринетт — обычная парижская школьница. Но когда городу грозит опасность, она превращается в Леди Баг. Вместе с Супер-Котом ей предстоит спасти Париж и разобраться в собственных чувствах.',
    duration: 21,
    episodeNames: [
      'Буревестник',
      'Пузырь',
      'Двойник',
      'Принцесса ароматов',
      'Фараон',
      'Месье Голубь',
      'Леди Вай-Фай',
      'Художник',
      'Роджер-полицейский',
      'Страшила',
      'Злобный купидон',
      'Тёмный рыцарь',
    ],
    cast: ['Анук Отбуа', 'Бенжамен Болен', 'Антуан Томе', 'Мари Нонненмахер'],
  },
  {
    id: 'star',
    title: 'Стар против сил зла',
    originalTitle: 'Star vs. the Forces of Evil',
    year: 2015,
    rating: 8.4,
    genres: ['Анимация', 'Фэнтези', 'Приключения'],
    seasons: 4,
    age: '12+',
    poster: asset('star', 'poster'),
    backdrop: asset('star', 'backdrop'),
    color: '#f2a2d3',
    type: 'series',
    tagline: 'Немного магии.\nМного неприятностей.',
    description:
      'Принцесса Стар Баттерфляй отправляется на Землю, чтобы научиться управлять волшебной палочкой. Но обычная подростковая жизнь быстро превращается в межпространственное приключение.',
    duration: 22,
    episodeNames: [
      'Стар приезжает на Землю',
      'Лучшие друзья',
      'Матч с монстром',
      'Школьный дух',
      'День рождения',
      'Монстр Арм',
      'Другой ученик',
      'Вечеринка Бриттни',
      'Весёлый автобус',
      'Путешествие в измерение',
    ],
    cast: ['Иден Шер', 'Адам Макартур', 'Грей Делайл', 'Алан Тьюдик'],
  },
  {
    id: 'breaking',
    title: 'Во все тяжкие',
    originalTitle: 'Breaking Bad',
    year: 2008,
    rating: 9.5,
    genres: ['Драма', 'Криминал', 'Триллер'],
    seasons: 5,
    age: '18+',
    poster: asset('breaking', 'poster'),
    backdrop: asset('breaking', 'backdrop'),
    color: '#ddcf8c',
    type: 'series',
    tagline: 'У каждого изменения\nесть своя цена.',
    description:
      'Школьный учитель химии Уолтер Уайт узнаёт о страшном диагнозе. Чтобы обеспечить будущее семьи, он объединяется с бывшим учеником — и начинает стремительно терять себя.',
    duration: 47,
    episodeNames: [
      'Пилот',
      'Кот в мешке',
      '…И мешок в реке',
      'Раковый больной',
      'Серая материя',
      'Пригоршня ничего',
      'Сделка без грубости',
    ],
    cast: ['Брайан Крэнстон', 'Аарон Пол', 'Анна Ганн', 'Дин Норрис'],
  },
  {
    id: 'arcane',
    title: 'Аркейн',
    originalTitle: 'Arcane',
    year: 2021,
    rating: 9.0,
    genres: ['Анимация', 'Фэнтези', 'Драма'],
    seasons: 2,
    age: '16+',
    poster: asset('arcane', 'poster'),
    backdrop: asset('arcane', 'backdrop'),
    color: '#b3a2ef',
    type: 'series',
    tagline: 'Два города. Две сестры.\nОдна история.',
    description:
      'В утопическом Пилтовере и его угнетённом подземном двойнике Зауне две сестры оказываются по разные стороны конфликта магических технологий и убеждений.',
    duration: 41,
    episodeNames: [
      'Добро пожаловать на игровую площадку',
      'Некоторым тайнам лучше остаться нераскрытыми',
      'Базовое насилие',
      'Счастливого Дня прогресса!',
      'Все хотят быть моими врагами',
      'Когда эти стены рухнут',
    ],
    cast: ['Хейли Стайнфелд', 'Элла Пернелл', 'Кевин Алехандро'],
  },
  {
    id: 'gravity',
    title: 'Гравити Фолз',
    originalTitle: 'Gravity Falls',
    year: 2012,
    rating: 8.9,
    genres: ['Анимация', 'Приключения', 'Комедия'],
    seasons: 2,
    age: '12+',
    poster: asset('gravity', 'poster'),
    backdrop: asset('gravity', 'backdrop'),
    color: '#e2b37c',
    type: 'series',
    tagline: 'Самое странное\nлето в твоей жизни.',
    description:
      'Близнецы Диппер и Мэйбл проводят лето у двоюродного дедушки в городке, где за каждым деревом прячется что-то необъяснимое.',
    duration: 22,
    episodeNames: [
      'Секреты Гравити Фолз',
      'Легенда о Живогрызе',
      'Охотники за головами',
      'Рука, качающая Мэйбл',
      'Магазин ужастиков',
      'Диппер против мужественности',
    ],
    cast: ['Джейсон Риттер', 'Кристен Шаал', 'Алекс Хирш'],
  },
  {
    id: 'adventure',
    title: 'Время приключений',
    originalTitle: 'Adventure Time',
    year: 2010,
    rating: 8.6,
    genres: ['Анимация', 'Фэнтези', 'Комедия'],
    seasons: 10,
    age: '12+',
    poster: asset('adventure', 'poster'),
    backdrop: asset('adventure', 'backdrop'),
    color: '#a6d8ef',
    type: 'series',
    tagline: 'Приключение\nуже за дверью.',
    description:
      'Финн и его лучший друг, волшебный пёс Джейк, исследуют удивительную страну Ууу. Всё возможно, если рядом друг.',
    duration: 11,
    episodeNames: [
      'Паника на пижамной вечеринке',
      'Проблемы в Бугристом пространстве',
      'Пленники любви',
      'Трусливый воин',
      'Энхиридион',
    ],
    cast: ['Джереми Шада', 'Джон Ди Маджио', 'Хинден Уолш'],
  },
  {
    id: 'dune',
    directors: ['Дени Вильнёв'],
    title: 'Дюна',
    originalTitle: 'Dune',
    year: 2021,
    rating: 8.0,
    genres: ['Фантастика', 'Приключения', 'Драма'],
    seasons: 1,
    age: '12+',
    poster: asset('dune', 'poster'),
    backdrop: asset('dune', 'backdrop'),
    color: '#d9bb90',
    type: 'movie',
    tagline: 'Будущее\nза пределами страха.',
    description:
      'Наследник дома Атрейдесов Пол прибывает на самую опасную планету во Вселенной. Среди бескрайних песков Арракиса ему предстоит найти свою судьбу.',
    duration: 155,
    episodeNames: ['Дюна'],
    cast: ['Тимоти Шаламе', 'Ребекка Фергюсон', 'Оскар Айзек', 'Зендея'],
  },
  {
    id: 'interstellar',
    directors: ['Кристофер Нолан'],
    title: 'Интерстеллар',
    originalTitle: 'Interstellar',
    year: 2014,
    rating: 8.7,
    genres: ['Фантастика', 'Драма', 'Приключения'],
    seasons: 1,
    age: '12+',
    poster: asset('interstellar', 'poster'),
    backdrop: asset('interstellar', 'backdrop'),
    color: '#acd2e4',
    type: 'movie',
    tagline: 'Любовь сильнее\nпространства и времени.',
    description:
      'Когда Земля становится непригодной для жизни, команда исследователей отправляется через червоточину искать новый дом для человечества.',
    duration: 169,
    episodeNames: ['Интерстеллар'],
    cast: ['Мэттью Макконахи', 'Энн Хэтэуэй', 'Джессика Честейн'],
  },
  {
    id: 'spiderverse',
    directors: ['Жуакин Душ Сантуш', 'Кемп Пауэрс', 'Джастин Томпсон'],
    title: 'Человек-паук: Паутина вселенных',
    originalTitle: 'Spider-Man: Across the Spider-Verse',
    year: 2023,
    rating: 8.6,
    genres: ['Анимация', 'Фантастика', 'Приключения'],
    seasons: 1,
    age: '12+',
    poster: asset('spiderverse', 'poster'),
    backdrop: asset('spiderverse', 'backdrop'),
    color: '#ef8dab',
    type: 'movie',
    tagline: 'Каждый может\nнадеть маску.',
    description:
      'Майлз Моралес путешествует по мультивселенной, где встречает команду Людей-пауков, защищающих само её существование.',
    duration: 140,
    episodeNames: ['Паутина вселенных'],
    cast: ['Шамеик Мур', 'Хейли Стайнфелд', 'Оскар Айзек'],
  },
];
/** Seed data describes prepared season-one entries only; no seasons are fabricated. */
export const shows: Show[] = seedShows.map((show) => ({
  ...show,
  visible: true,
  availableSeasons: [1],
  episodes: show.episodeNames.map((title, episode) => ({
    id: `${show.id}-s1-e${episode + 1}`,
    showId: show.id,
    season: 1,
    episode,
    title,
    durationSeconds: show.duration * 60,
    thumbnail: ['rick', 'ladybug', 'star', 'breaking'].includes(show.id)
      ? `/assets/${show.id}-episode-${(episode % 6) + 1}.jpg`
      : show.backdrop,
    availability: 'unavailable' as const,
  })),
}));
export const worlds = shows.slice(0, 4);
let remoteCatalog: Show[] | null = null;
const remoteTitles = new Map<string, Show>();
export function setCatalogSnapshot(items: Show[]): void {
  remoteCatalog = items;
  items.forEach((show) => remoteTitles.set(show.id, show));
}
export function setTitleSnapshot(show: Show): void {
  remoteTitles.set(show.id, show);
  if (remoteCatalog)
    remoteCatalog = remoteCatalog.map((item) => (item.id === show.id ? show : item));
}

export type CatalogOverride = { title?: string; rating?: number; visible?: boolean };
function catalogOverrides(): Record<string, CatalogOverride> {
  const stored = readStorage<unknown>('frame:admin:catalog', {});
  return stored && typeof stored === 'object' && !Array.isArray(stored)
    ? (stored as Record<string, CatalogOverride>)
    : {};
}
function applyOverride(show: Show, override: CatalogOverride | undefined): Show {
  return {
    ...show,
    title:
      typeof override?.title === 'string' && override.title.trim()
        ? override.title.trim()
        : show.title,
    rating:
      typeof override?.rating === 'number' && Number.isFinite(override.rating)
        ? Math.min(10, Math.max(0, override.rating))
        : show.rating,
    visible: typeof override?.visible === 'boolean' ? override.visible : show.visible,
  };
}
/** Public discovery lists honor local visibility edits; the seed catalogue stays intact. */
export function getLocalAllCatalog(): Show[] {
  const overrides = catalogOverrides();
  return shows.map((show) => applyOverride(show, overrides[show.id]));
}
export function getLocalShow(id: string | undefined): Show | undefined {
  return getLocalAllCatalog().find((show) => show.id === id);
}
export function getCatalog(): Show[] {
  return (remoteCatalog ?? getLocalAllCatalog()).filter((show) => show.visible);
}
/** Synchronous compatibility only; new routes use the asynchronous useTitle hook. */
export function getShow(id: string | undefined): Show | undefined {
  return id
    ? (remoteTitles.get(id) ?? (remoteCatalog === null ? getLocalShow(id) : undefined))
    : undefined;
}
export function readStorage<T>(key: string, fallback: T): T {
  const value = readRaw(key);
  return value === undefined ? fallback : (value as T);
}
/** Legacy compatibility writes retain their shape; domain stores validate and version new writes. */
export function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(deviceKey(key), JSON.stringify(unwrapStored(value)));
    emitStoreEvent('frame:storage-updated', { key });
  } catch {
    /* Private browsers may disable persistence. */
  }
}

export function countLabel(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100,
    b = a % 10;
  return `${n} ${forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2]}`;
}
