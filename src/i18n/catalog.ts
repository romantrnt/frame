import type { Show } from '../services/contracts';
import seedText from './catalog/seed-text.json';

type Language = 'ru' | 'en' | 'zh';
type Rule = readonly string[];
type EpisodeText = { title: Rule; description?: Rule };
type ShowText = {
  title: Rule;
  description: Rule;
  tagline?: Rule;
  genres: readonly Rule[];
  cast: readonly Rule[];
  directors?: readonly Rule[];
  episodes: Record<string, EpisodeText>;
};

const translations: Record<string, ShowText> = seedText;

export function localizeShow(show: Show, lang: Language): Show {
  if (lang === 'ru' || !Object.hasOwn(translations, show.id)) return show;

  const copy = translations[show.id];
  const index = lang === 'en' ? 1 : 2;
  const translate = (text: string, rule?: Rule) =>
    rule?.[0] === text ? (rule[index] ?? text) : text;
  const translateList = (list: string[], rules: readonly Rule[]) =>
    list.map((text) =>
      translate(
        text,
        rules.find((rule) => rule[0] === text),
      ),
    );

  // Match only the shipped text, within its original title and episode identities.
  // A matching title on a user-created record must not inherit these translations.
  const seedEpisodeNames = Object.values(copy.episodes);
  return {
    ...show,
    title: translate(show.title, copy.title),
    description: translate(show.description, copy.description),
    tagline: translate(show.tagline, copy.tagline),
    genres: translateList(show.genres, copy.genres),
    cast: translateList(show.cast, copy.cast),
    ...(show.directors && copy.directors
      ? { directors: translateList(show.directors, copy.directors) }
      : {}),
    episodeNames: show.episodeNames.map((text, position) =>
      translate(text, seedEpisodeNames[position]?.title),
    ),
    episodes: show.episodes.map((episode) => {
      if (episode.showId !== show.id || !Object.hasOwn(copy.episodes, episode.id)) return episode;
      const episodeCopy = copy.episodes[episode.id];
      return {
        ...episode,
        title: translate(episode.title, episodeCopy.title),
        ...(episode.description === undefined
          ? {}
          : { description: translate(episode.description, episodeCopy.description) }),
      };
    }),
  };
}
