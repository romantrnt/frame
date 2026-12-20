import { publicPath } from './publicPath.ts';
import type { MediaSource, MediaTrack, PlaybackManifest, Show } from './services/contracts';

type Film = {
  id: string;
  title: string;
  originalTitle: string;
  year: number;
  genres: string[];
  seconds: number;
  color: string;
  description: string;
  directors: string[];
  cast?: string[];
  attribution: string;
  sources: MediaSource[];
  tracks?: MediaTrack[];
  trailer?: string;
};

function blenderVideo(filename: string, height: number): MediaSource {
  return {
    src: `https://video.blender.org/object-storage/web_videos/${filename}.mp4`,
    type: 'video/mp4',
    height,
    label: 'Blender',
  };
}

const openFilms: Film[] = [
  {
    id: 'spring',
    title: 'Весна',
    originalTitle: 'Spring',
    year: 2019,
    genres: ['Анимация', 'Фэнтези', 'Короткий метр'],
    seconds: 464.167,
    color: '#d6b896',
    description:
      'В горной долине зима никак не кончается. Юная пастушка и её пёс отправляются в лес, где спят древние духи, от которых зависит приход весны.',
    directors: ['Энди Горачек'],
    attribution: 'Spring © Blender Foundation · CC BY 4.0',
    sources: [
      {
        src: publicPath('films/spring.mp4'),
        type: 'video/mp4',
        height: 360,
        label: 'Локальная копия',
      },
      blenderVideo('3d95fb3d-c866-42c8-9db1-fe82f48ccb95-480', 480),
    ],
  },
  {
    id: 'sintel',
    title: 'Синтел',
    originalTitle: 'Sintel',
    year: 2010,
    genres: ['Анимация', 'Фэнтези', 'Приключения', 'Короткий метр'],
    seconds: 888,
    color: '#daa36c',
    description:
      'Синтел выхаживает раненого дракончика, но однажды его уносит взрослый дракон. Поиски приводят девушку через горные перевалы к пещере, где ей предстоит сделать выбор.',
    directors: ['Колин Леви'],
    cast: ['Халина Рейн', 'Рутгер Хауэр'],
    attribution: 'Sintel © Blender Foundation · CC BY 3.0',
    trailer: publicPath('films/sintel-trailer.mp4'),
    tracks: [
      {
        src: publicPath('films/sintel-ru.vtt'),
        kind: 'subtitles',
        srcLang: 'ru',
        label: 'Русские',
      },
      {
        src: publicPath('films/sintel-en.vtt'),
        kind: 'subtitles',
        srcLang: 'en',
        label: 'Английские',
      },
    ],
    sources: [blenderVideo('0eb052d0-fd51-43e6-aa33-ecdbf77a5d40-480', 480)],
  },
  {
    id: 'charge',
    title: 'Заряд',
    originalTitle: 'Charge',
    year: 2022,
    genres: ['Анимация', 'Фантастика', 'Короткий метр'],
    seconds: 263,
    color: '#75c7e8',
    description:
      'В мире, где энергия на исходе, старик пробирается на фабрику батарей. Одно неверное движение будит охранного робота.',
    directors: ['Хьяльти Хьяульмарссон'],
    attribution: 'Charge © Blender Foundation · CC BY',
    sources: [blenderVideo('70528f27-fd51-479f-8146-abb5a7a81fff-720', 720)],
  },
  {
    id: 'big-buck-bunny',
    title: 'Большой Бак Банни',
    originalTitle: 'Big Buck Bunny',
    year: 2008,
    genres: ['Анимация', 'Комедия', 'Короткий метр'],
    seconds: 596,
    color: '#a4bc8c',
    description:
      'Кролик Бак любит тишину и бабочек. Когда трое лесных задир портят ему утро, Бак решает преподать им урок.',
    directors: ['Саша Гедде'],
    attribution: 'Big Buck Bunny © Blender Foundation · CC BY 3.0',
    sources: [blenderVideo('bf1f3fb5-b119-4f9f-9930-8e20e892b898-480', 480)],
  },
  {
    id: 'tears-of-steel',
    title: 'Стальные слёзы',
    originalTitle: 'Tears of Steel',
    year: 2012,
    genres: ['Фантастика', 'Драма', 'Короткий метр'],
    seconds: 734,
    color: '#a6b9c8',
    description:
      'В Амстердаме будущего люди пытаются остановить восстание роботов, воссоздавая одну сцену из прошлого. Началась она с разговора на мосту.',
    directors: ['Иэн Хьюберт'],
    cast: ['Дерек де Линт', 'Серхио Хасселбайнк', 'Дениз Реберген'],
    attribution: 'Tears of Steel © Blender Foundation · CC BY 3.0',
    sources: [blenderVideo('8533ea43-4271-4a57-9694-e9d0b35e1aa1-480', 480)],
  },
  {
    id: 'cosmos-laundromat',
    title: 'Космическая прачечная',
    originalTitle: 'Cosmos Laundromat: First Cycle',
    year: 2015,
    genres: ['Анимация', 'Фантастика', 'Драма', 'Короткий метр'],
    seconds: 730,
    color: '#c17d6b',
    description:
      'На пустынном острове баран Франк встречает торговца Виктора. Тот предлагает Франку прожить множество жизней, каждая в новом мире и всего на несколько минут.',
    directors: ['Матьё Овре'],
    cast: ['Пьер Бокма', 'Рейнаут Схолтен ван Ашат', 'Браха ван Дусбург'],
    attribution: 'Cosmos Laundromat © Blender Foundation · CC BY 3.0',
    sources: [blenderVideo('f507dfdc-e73e-45a4-9778-d758cbe1ce96-480', 480)],
  },
  {
    id: 'elephants-dream',
    title: 'Сон слонов',
    originalTitle: 'Elephants Dream',
    year: 2006,
    genres: ['Анимация', 'Фантастика', 'Короткий метр'],
    seconds: 654,
    color: '#b99d77',
    description:
      'Пруг ведёт юного Эмо по огромной машине, полной живых механизмов. Эмо всё меньше верит рассказам своего проводника.',
    directors: ['Бассам Курдали'],
    cast: ['Тиго Гернандт', 'Кас Янсен'],
    attribution:
      'Elephants Dream © Blender Foundation / Netherlands Media Art Institute · CC BY 2.5',
    sources: [blenderVideo('cccc3e60-0291-4ecc-aa56-39b2e2c7d0d5-480', 480)],
  },
];

export const films: Show[] = openFilms.map((film) => {
  const backdrop = publicPath(`films/${film.id}-backdrop.webp`);
  return {
    id: film.id,
    title: film.title,
    originalTitle: film.originalTitle,
    year: film.year,
    genres: film.genres,
    duration: Math.round(film.seconds / 60),
    rating: 0,
    age: '',
    description: film.description,
    directors: film.directors,
    cast: film.cast ?? [],
    poster: publicPath(`films/${film.id}-poster.webp`),
    backdrop,
    trailer: film.trailer,
    color: film.color,
    type: 'movie',
    tagline: '',
    seasons: 1,
    availableSeasons: [1],
    visible: true,
    episodeNames: [film.title],
    episodes: [
      {
        id: `${film.id}-feature`,
        showId: film.id,
        season: 1,
        episode: 0,
        title: film.title,
        thumbnail: backdrop,
        durationSeconds: film.seconds,
        availability: 'available',
      },
    ],
  };
});

export const filmPlayback: PlaybackManifest[] = openFilms.map((film) => ({
  showId: film.id,
  season: 1,
  episode: 0,
  title: film.title,
  durationSeconds: film.seconds,
  isDemo: false,
  attribution: film.attribution,
  poster: publicPath(`films/${film.id}-backdrop.webp`),
  sources: film.sources,
  tracks: film.tracks ?? [],
}));

const caminandesEpisodes = [
  {
    title: 'Лама и дорога (Llama Drama)',
    description: 'Лама Коро пытается перебраться на другую сторону дороги в Патагонии.',
    seconds: 90,
    source: {
      src: publicPath('films/caminandes-1.mp4'),
      type: 'video/mp4' as const,
      height: 360,
      label: 'Локальная копия',
    },
  },
  {
    title: 'За оградой (Gran Dillama)',
    description: 'Между Коро и вкусной травой всего одна ограда. У ограды есть сюрприз.',
    seconds: 146,
    source: blenderVideo('fb70d459-48d2-4db5-adba-813c84f9200a-480', 480),
  },
  {
    title: 'Друзья (Llamigos)',
    description: 'В зимней Патагонии Коро и пингвин Оти охотятся за последней ягодой.',
    seconds: 150,
    source: blenderVideo('23f3ef79-15dc-44c5-aa45-cf92e78a4509-480', 480),
  },
];

const caminandes: Show = {
  id: 'caminandes',
  title: 'Каминандес',
  originalTitle: 'Caminandes',
  year: 2013,
  genres: ['Анимация', 'Комедия', 'Короткий метр'],
  duration: 2,
  rating: 0,
  age: '',
  description:
    'Короткие истории о ламе Коро, которая ищет еду в Патагонии. По пути ей попадаются машины, электрическая ограда и пингвин с таким же хорошим аппетитом.',
  directors: ['Пабло Васкес'],
  cast: [],
  poster: publicPath('films/caminandes-poster.webp'),
  backdrop: publicPath('films/caminandes-backdrop.webp'),
  color: '#dfad74',
  type: 'series',
  tagline: '',
  seasons: 1,
  availableSeasons: [1],
  visible: true,
  episodeNames: caminandesEpisodes.map(({ title }) => title),
  episodes: caminandesEpisodes.map(({ title, description, seconds }, episode) => ({
    id: 'caminandes-' + (episode + 1),
    showId: 'caminandes',
    season: 1,
    episode,
    title,
    description,
    durationSeconds: seconds,
    thumbnail: publicPath(`films/caminandes-${episode + 1}.webp`),
    availability: 'available',
  })),
};

films.push(caminandes);
filmPlayback.push(
  ...caminandesEpisodes.map(({ title, seconds, source }, episode) => ({
    showId: caminandes.id,
    season: 1,
    episode,
    title,
    durationSeconds: seconds,
    isDemo: false,
    attribution: 'Caminandes © Blender Foundation · Creative Commons',
    poster: caminandes.episodes[episode].thumbnail,
    sources: [source],
    tracks: [],
  })),
);
