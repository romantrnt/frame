import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useLanguage } from '../i18n';
import type { Show } from '../services/contracts';
import './film-credits.css';

type Copy = readonly [string, string, string];
type Source = { label: Copy; href: string };
type Credit = {
  id: string;
  title: Copy;
  original: string;
  owner: string;
  project: string;
  license: string;
  licenseUrl: string;
  changes: Copy;
  scenes?: string;
  sources: Source[];
};

const sourceNames = {
  film: ['Полный фильм', 'Full film', '完整影片'] as Copy,
  image: ['Исходный кадр', 'Original still', '原始剧照'] as Copy,
  trailer: ['Официальный трейлер', 'Official trailer', '官方预告片'] as Copy,
  subtitles: ['Исходные субтитры', 'Original subtitles', '原始字幕'] as Copy,
};
const video = (id: string) => `https://video.blender.org/object-storage/web_videos/${id}.mp4`;
const image = (path: string) => `https://studio.blender.org/files/public/thumbnail/${path}`;
const by = (version: string) => `https://creativecommons.org/licenses/by/${version}/`;
const foundation = 'Blender Foundation';
const credits: Credit[] = [
  {
    id: 'spring',
    title: ['Весна', 'Spring', '春'],
    original: 'Spring',
    owner: foundation,
    project: 'https://studio.blender.org/projects/spring/',
    license: 'CC BY 4.0',
    licenseUrl: by('4.0'),
    changes: [
      'Локальная копия уменьшена до 860×360 и перекодирована в H.264/AAC для быстрого начала просмотра. Полный хронометраж 7:44 и титры сохранены. Кадры галереи извлечены из версии 1920×804; малые превью главной — на 1:52 и 3:45.',
      'The local copy was resized to 860×360 and transcoded to H.264/AAC for a quick playback start. The full 7:44 runtime and credits are preserved. Gallery stills come from the 1920×804 version; small homepage previews are taken at 1:52 and 3:45.',
      '本地副本缩小为 860×360，并转码为 H.264/AAC，以便快速开始播放。保留了完整的 7:44 时长和片尾字幕。画廊剧照取自 1920×804 版本；首页小型预览取自 1:52 和 3:45。',
    ],
    scenes: '0:28 · 1:13 · 2:18 · 3:04 · 3:49',
    sources: [
      { label: sourceNames.film, href: video('3d95fb3d-c866-42c8-9db1-fe82f48ccb95-480') },
      { label: sourceNames.image, href: image('ea/65/ea65feaacf95911f39844e2ea97e68b5_m.webp') },
    ],
  },
  {
    id: 'sintel',
    title: ['Синтел', 'Sintel', '辛特尔'],
    original: 'Sintel',
    owner: foundation,
    project: 'https://durian.blender.org/about/',
    license: 'CC BY 3.0',
    licenseUrl: by('3.0'),
    changes: [
      'Официальный трейлер сохранён без перекодирования. Русские и английские субтитры проекта Durian преобразованы из SRT в WebVTT. Малые превью главной взяты из трейлера на 0:14 и 0:27; кадры галереи — из полного фильма.',
      'The official trailer is included without transcoding. Russian and English subtitles from the Durian project were converted from SRT to WebVTT. Small homepage previews come from the trailer at 0:14 and 0:27; gallery stills come from the full film.',
      '官方预告片未经转码保留。Durian 项目的俄语和英语字幕从 SRT 转换为 WebVTT。首页小型预览取自预告片的 0:14 和 0:27；画廊剧照取自完整影片。',
    ],
    scenes: '1:32 · 2:47 · 3:49 · 5:26 · 7:50',
    sources: [
      { label: sourceNames.film, href: video('0eb052d0-fd51-43e6-aa33-ecdbf77a5d40-480') },
      { label: sourceNames.image, href: image('03/f7/03f7b0d15c55b428680d4c6bb313f742_m.webp') },
      { label: sourceNames.trailer, href: 'https://media.w3.org/2010/05/sintel/trailer.mp4' },
      { label: sourceNames.subtitles, href: 'https://durian.blender.org/download/' },
    ],
  },
  {
    id: 'charge',
    title: ['Заряд', 'Charge', '充能'],
    original: 'Charge',
    owner: foundation,
    project: 'https://studio.blender.org/projects/charge/',
    license: 'CC BY',
    licenseUrl: 'https://projects.blender.org/studio/blender-studio/issues/104649',
    changes: [
      'Фон и обложка подготовлены из стоп-кадров на 1:35 и 2:00. В галерею добавлены три кадра из полного фильма. Лицензия CC BY приведена по подтверждению Blender Studio.',
      'The backdrop and poster were prepared from frames at 1:35 and 2:00. Three stills from the full film appear in the gallery. The CC BY license is listed following Blender Studio’s confirmation.',
      '背景图和海报取自 1:35 和 2:00 的画面。画廊包含完整影片中的三张剧照。CC BY 许可依据 Blender Studio 的确认列出。',
    ],
    scenes: '1:13 · 2:35 · 3:07',
    sources: [{ label: sourceNames.film, href: video('70528f27-fd51-479f-8146-abb5a7a81fff-720') }],
  },
  {
    id: 'big-buck-bunny',
    title: ['Большой Бак Банни', 'Big Buck Bunny', '大雄兔'],
    original: 'Big Buck Bunny',
    owner: foundation,
    project: 'https://peach.blender.org/about/',
    license: 'CC BY 3.0',
    licenseUrl: by('3.0'),
    changes: [
      'Фон и вертикальная обложка подготовлены из кадра Blender Studio. Пять дополнительных изображений галереи извлечены из полного фильма.',
      'The backdrop and portrait poster were prepared from a Blender Studio still. Five additional gallery images were extracted from the full film.',
      '背景图和竖版海报根据 Blender Studio 的剧照制作。画廊中的另外五张图片取自完整影片。',
    ],
    scenes: '1:01 · 2:13 · 3:00 · 4:42 · 5:12',
    sources: [
      { label: sourceNames.film, href: video('bf1f3fb5-b119-4f9f-9930-8e20e892b898-480') },
      { label: sourceNames.image, href: image('92/96/9296b1255fff3ef0e25da43f70616349_m.webp') },
    ],
  },
  {
    id: 'tears-of-steel',
    title: ['Стальные слёзы', 'Tears of Steel', '钢铁之泪'],
    original: 'Tears of Steel',
    owner: foundation,
    project: 'https://mango.blender.org/about/',
    license: 'CC BY 3.0',
    licenseUrl: by('3.0'),
    changes: [
      'Фон и вертикальная обложка подготовлены из кадра Blender Studio. Пять дополнительных изображений галереи извлечены из полного фильма.',
      'The backdrop and portrait poster were prepared from a Blender Studio still. Five additional gallery images were extracted from the full film.',
      '背景图和竖版海报根据 Blender Studio 的剧照制作。画廊中的另外五张图片取自完整影片。',
    ],
    scenes: '1:00 · 2:00 · 2:31 · 3:30 · 5:07',
    sources: [
      { label: sourceNames.film, href: video('8533ea43-4271-4a57-9694-e9d0b35e1aa1-480') },
      { label: sourceNames.image, href: image('3c/83/3c833d978e7de4b58eaa1a12be541664_m.webp') },
    ],
  },
  {
    id: 'cosmos-laundromat',
    title: ['Космическая прачечная', 'Cosmos Laundromat: First Cycle', '宇宙洗衣店：第一轮'],
    original: 'Cosmos Laundromat: First Cycle',
    owner: foundation,
    project: 'https://gooseberry.blender.org/about/',
    license: 'CC BY 3.0',
    licenseUrl: by('3.0'),
    changes: [
      'Фон и вертикальная обложка подготовлены из кадра Blender Studio. Пять дополнительных изображений галереи извлечены из полного фильма.',
      'The backdrop and portrait poster were prepared from a Blender Studio still. Five additional gallery images were extracted from the full film.',
      '背景图和竖版海报根据 Blender Studio 的剧照制作。画廊中的另外五张图片取自完整影片。',
    ],
    scenes: '1:40 · 2:40 · 3:34 · 5:12 · 6:50',
    sources: [
      { label: sourceNames.film, href: video('f507dfdc-e73e-45a4-9778-d758cbe1ce96-480') },
      { label: sourceNames.image, href: image('75/54/7554352c0ec78a8540a8e5f3b3671927_m.webp') },
    ],
  },
  {
    id: 'elephants-dream',
    title: ['Сон слонов', 'Elephants Dream', '大象之梦'],
    original: 'Elephants Dream',
    owner: 'Blender Foundation / Netherlands Media Art Institute',
    project: 'https://orange.blender.org/press/',
    license: 'CC BY 2.5',
    licenseUrl: by('2.5'),
    changes: [
      'Фон и вертикальная обложка подготовлены из кадра Blender Studio. Четыре дополнительных изображения галереи извлечены из полного фильма.',
      'The backdrop and portrait poster were prepared from a Blender Studio still. Four additional gallery images were extracted from the full film.',
      '背景图和竖版海报根据 Blender Studio 的剧照制作。画廊中的另外四张图片取自完整影片。',
    ],
    scenes: '0:51 · 2:54 · 3:29 · 6:10',
    sources: [
      { label: sourceNames.film, href: video('cccc3e60-0291-4ecc-aa56-39b2e2c7d0d5-480') },
      { label: sourceNames.image, href: image('04/77/0477dfea1d88a94ba1a75f99f433b8f6_m.webp') },
    ],
  },
  {
    id: 'caminandes',
    title: ['Каминандес', 'Caminandes', '安第斯骆马'],
    original: 'Caminandes',
    owner: foundation,
    project: 'https://studio.blender.org/projects/api/assets/2362/',
    license: 'CC BY 4.0',
    licenseUrl: by('4.0'),
    changes: [
      'Llama Drama: локальная копия H.264/AAC, 640×360, полный хронометраж 1:30 и титры сохранены. Кадр серии взят на 0:10, превью главной — на 0:14 и 0:49. Gran Dillama (2:26) и Llamigos (2:30) передаются напрямую с Blender. Их изображения взяты из Blender Studio; кадр Gran Dillama используется также для фона и вертикальной обложки.',
      'Llama Drama: local H.264/AAC copy at 640×360, with the full 1:30 runtime and credits preserved. The episode still is taken at 0:10; homepage previews at 0:14 and 0:49. Gran Dillama (2:26) and Llamigos (2:30) stream directly from Blender. Their images come from Blender Studio; the Gran Dillama still also supplies the backdrop and portrait poster.',
      'Llama Drama：本地 H.264/AAC 副本分辨率为 640×360，保留完整的 1:30 时长及片尾字幕。单集剧照取自 0:10，首页预览取自 0:14 和 0:49。Gran Dillama（2:26）和 Llamigos（2:30）由 Blender 直接提供视频流。两集的图片来自 Blender Studio；Gran Dillama 的剧照也用于背景图和竖版海报。',
    ],
    sources: [
      {
        label: ['Llama Drama · источник', 'Llama Drama · source', 'Llama Drama · 来源'],
        href: 'https://studio.blender.org/projects/api/assets/2362/',
      },
      {
        label: ['Gran Dillama · источник', 'Gran Dillama · source', 'Gran Dillama · 来源'],
        href: 'https://studio.blender.org/projects/api/assets/2363/',
      },
      {
        label: ['Llamigos · источник', 'Llamigos · source', 'Llamigos · 来源'],
        href: 'https://studio.blender.org/projects/api/assets/2417/',
      },
      {
        label: ['Gran Dillama · видео', 'Gran Dillama · video', 'Gran Dillama · 视频'],
        href: video('fb70d459-48d2-4db5-adba-813c84f9200a-480'),
      },
      {
        label: ['Llamigos · видео', 'Llamigos · video', 'Llamigos · 视频'],
        href: video('23f3ef79-15dc-44c5-aa45-cf92e78a4509-480'),
      },
      {
        label: ['Gran Dillama · кадр', 'Gran Dillama · still', 'Gran Dillama · 剧照'],
        href: image('80/4b/804beb324d82e98db44d8308d9e6f495_m.webp'),
      },
      {
        label: ['Llamigos · кадр', 'Llamigos · still', 'Llamigos · 剧照'],
        href: image('6e/84/6e84fd08dda59d66aeb2152cb879f160_m.webp'),
      },
    ],
  },
];

const copy = {
  title: ['Авторы и лицензии', 'Creators and licenses', '创作者与许可'] as Copy,
  intro: [
    'Открытые фильмы, их авторы и материалы, использованные в стартовой подборке Frame. Права на фильмы и кадры остаются у указанных правообладателей.',
    'Open films, their creators, and the materials used in Frame’s starter collection. The films and stills remain the property of the credited rights holders.',
    'Frame 初始片单中的开放影片、创作者及所用素材。影片和剧照的权利归以下署名的权利人所有。',
  ] as Copy,
  contents: ['Фильмы на этой странице', 'Films on this page', '本页影片'] as Copy,
  preparation: ['Изменения в Frame', 'Changes made for Frame', 'Frame 对素材的处理'] as Copy,
  images: [
    'Кадры и обложки преобразованы в WebP. Вертикальные постеры кадрированы; в галереях, на главной и в киноленте изображения могут быть уменьшены, обрезаны или показаны через маску. Авторство и лицензия каждого изображения соответствуют указанному ниже фильму.',
    'Stills and covers were converted to WebP. Portrait posters were cropped; galleries, the homepage and the filmstrip may resize, crop or mask images. Each image retains the attribution and license of its film listed below.',
    '剧照和封面已转换为 WebP。竖版海报经过裁切；画廊、首页和胶片栏中的图片可能被缩放、裁切或通过遮罩显示。每张图片均适用下方对应影片的署名和许可。',
  ] as Copy,
  previews: [
    'Превью перемотки показывает кадр выбранного видео. Сохранённые моменты могут содержать уменьшенный JPEG-кадр шириной 192 px. Кадрирование, маски и экранные эффекты при показе не меняют авторство исходного фильма.',
    'Seek previews display a frame from the selected video. Saved moments may include a resized JPEG frame 192 px wide. Display crops, masks and screen effects do not change the original film’s authorship.',
    '拖动进度条时的预览显示所选视频中的画面。保存的时刻可能包含宽度为 192 px 的 JPEG 缩略图。显示时的裁切、遮罩和屏幕效果不改变原影片的作者归属。',
  ] as Copy,
  reuse: [
    'При повторном использовании сохраняйте авторство, название произведения, ссылку на его источник и лицензию; указывайте свои изменения. Полные условия открываются по ссылке лицензии у каждого фильма.',
    'When reusing material, retain the creator credit, work title, source and license links, and identify your changes. Open each film’s license link for its full terms.',
    '再次使用素材时，请保留创作者署名、作品名称、来源与许可链接，并注明您所做的修改。各影片的许可链接提供完整条款。',
  ] as Copy,
  streaming: [
    'Внешние видео открываются напрямую с video.blender.org. При их просмотре Blender получает сетевой запрос вашего браузера. Локальные копии отдаёт сайт Frame. Использование материалов не означает одобрения Frame их авторами.',
    'External videos stream directly from video.blender.org, which receives your browser’s network request. Local copies are served by the Frame site. Use of these materials does not imply that their creators endorse Frame.',
    '外部视频直接由 video.blender.org 提供，播放时该服务会收到浏览器的网络请求。本地副本由 Frame 网站提供。使用这些素材并不表示其创作者认可或推荐 Frame。',
  ] as Copy,
  project: ['Авторы и проект', 'Creators and project', '创作者与项目'] as Copy,
  scenes: ['Кадры галереи', 'Gallery frames', '画廊画面'] as Copy,
  film: ['Карточка фильма', 'Film details', '影片详情'] as Copy,
  link: [
    'Авторы, источники и лицензия',
    'Credits, sources and license',
    '署名、来源与许可',
  ] as Copy,
};

function useCopy() {
  const language = useLanguage();
  const index = language === 'en' ? 1 : language === 'zh' ? 2 : 0;
  return (value: Copy) => value[index];
}

export function FilmCreditLink({ show }: { show: Show }) {
  const text = useCopy();
  if (!credits.some((credit) => credit.id === show.id)) return null;
  return (
    <Link
      className="film-credit-link"
      to={`/credits?film=${encodeURIComponent(show.id)}`}
      aria-label={`${text(copy.link)}: ${show.title}`}
    >
      {text(copy.link)}
      <ArrowUpRight size={15} aria-hidden="true" />
    </Link>
  );
}

export function FilmCredits() {
  const text = useCopy();
  const [params] = useSearchParams();
  const selected = credits.find((credit) => credit.id === params.get('film'))?.id;
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`film-credit-${selected}`);
      target?.scrollIntoView?.({ block: 'start' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  return (
    <div className="film-credits page-container">
      <header className="film-credits-header">
        <h1>{text(copy.title)}</h1>
        <p>{text(copy.intro)}</p>
      </header>
      <nav className="film-credits-index" aria-label={text(copy.contents)}>
        {credits.map((credit) => (
          <Link
            key={credit.id}
            to={`/credits?film=${credit.id}`}
            aria-current={selected === credit.id ? 'location' : undefined}
          >
            {text(credit.title)}
          </Link>
        ))}
      </nav>
      <section
        className="film-credits-preparation"
        aria-labelledby="film-credits-preparation-title"
      >
        <h2 id="film-credits-preparation-title">{text(copy.preparation)}</h2>
        <div>
          <p>{text(copy.images)}</p>
          <p>{text(copy.previews)}</p>
          <p>{text(copy.reuse)}</p>
        </div>
      </section>
      <div className="film-credits-list">
        {credits.map((credit, index) => (
          <section
            key={credit.id}
            id={`film-credit-${credit.id}`}
            className="film-credit"
            data-selected={selected === credit.id}
            tabIndex={-1}
            aria-labelledby={`film-credit-title-${credit.id}`}
          >
            <header>
              <span className="film-credit-number" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2 id={`film-credit-title-${credit.id}`}>{text(credit.title)}</h2>
              {text(credit.title) !== credit.original && (
                <p className="film-credit-original" lang="en">
                  {credit.original}
                </p>
              )}
              <p className="film-credit-owner">© {credit.owner}</p>
              <a
                className="film-credit-license"
                href={credit.licenseUrl}
                target="_blank"
                rel="noreferrer"
              >
                {credit.license}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </header>
            <div className="film-credit-body">
              <p>{text(credit.changes)}</p>
              {credit.scenes && (
                <p className="film-credit-scenes">
                  <span>{text(copy.scenes)}</span>
                  <span>{credit.scenes}</span>
                </p>
              )}
              <ul className="film-credit-sources">
                <li>
                  <a href={credit.project} target="_blank" rel="noreferrer">
                    {text(copy.project)}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </li>
                {credit.sources.map((source) => (
                  <li key={source.href}>
                    <a href={source.href} target="_blank" rel="noreferrer">
                      {text(source.label)}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
              <Link className="film-credit-detail" to={`/title/${credit.id}`}>
                {text(copy.film)}
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </section>
        ))}
      </div>
      <p className="film-credits-note">{text(copy.streaming)}</p>
    </div>
  );
}
