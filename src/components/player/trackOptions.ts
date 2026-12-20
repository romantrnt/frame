export type TrackIdentity = { language?: string; label?: string };
export type SelectableTrack = {
  id: string;
  language?: string;
  label: string;
  default?: boolean;
  forced?: boolean;
};

const aliases: Record<string, string> = {
  eng: 'en',
  rus: 'ru',
  zho: 'zh',
  chi: 'zh',
  cmn: 'zh',
  jpn: 'ja',
  kor: 'ko',
  fra: 'fr',
  fre: 'fr',
  deu: 'de',
  ger: 'de',
  spa: 'es',
  por: 'pt',
  ita: 'it',
};

export function trackLanguage(value: string | undefined) {
  if (!value) return undefined;
  const code = value.trim().replaceAll('_', '-').toLowerCase();
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(code) || code.length > 35) return undefined;
  const [language, ...subtags] = code.split('-');
  if (language === 'und' || language === 'zxx') return undefined;
  return [aliases[language] ?? language, ...subtags].join('-');
}

const name = (value: string | undefined) => value?.trim().toLowerCase() || undefined;

export function trackIdentity(track: SelectableTrack): TrackIdentity | undefined {
  const language = trackLanguage(track.language);
  const label = track.label.trim().slice(0, 160);
  return language || label ? { language, label: label || undefined } : undefined;
}

const byDefault = <T extends SelectableTrack>(choices: T[]): T | undefined =>
  choices.find((choice) => choice.default && !choice.forced) ??
  choices.find((choice) => !choice.forced) ??
  choices[0];

function matchLanguage<T extends SelectableTrack>(choices: T[], language: string | undefined) {
  const target = trackLanguage(language);
  if (!target) return undefined;
  const base = target.split('-')[0];
  return (
    byDefault(choices.filter((item) => trackLanguage(item.language) === target)) ??
    byDefault(choices.filter((item) => trackLanguage(item.language)?.split('-')[0] === base))
  );
}

export function selectTrack<T extends SelectableTrack>(
  choices: T[],
  preference: TrackIdentity | undefined,
  uiLanguage: string,
  active?: string,
) {
  let chosen: T | undefined;
  if (preference) {
    const savedLanguage = trackLanguage(preference.language);
    const savedName = name(preference.label);
    if (savedName) {
      chosen = choices.find(
        (item) =>
          name(item.label) === savedName &&
          (!savedLanguage ||
            trackLanguage(item.language)?.split('-')[0] === savedLanguage.split('-')[0]),
      );
    }
    chosen ??= matchLanguage(choices, savedLanguage);
    if (chosen) return { chosen, fallback: false };
  }

  const matchingUi = matchLanguage(choices, uiLanguage);
  return {
    chosen:
      matchingUi ??
      byDefault(choices.filter((item) => item.default)) ??
      choices.find((item) => item.id === active && !item.forced) ??
      byDefault(choices),
    fallback:
      Boolean(preference) ||
      (!matchingUi && choices.some((item) => Boolean(trackLanguage(item.language)))),
  };
}
