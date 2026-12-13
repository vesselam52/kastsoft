import tr from './tr.json';
import en from './en.json';

// Yeni dil eklemek için: xx.json dosyasını oluştur, aşağıya ekle.
export const dictionaries = { tr, en } as const;
export type Lang = keyof typeof dictionaries;
export const languages = Object.keys(dictionaries) as Lang[];
export const defaultLang: Lang = 'tr';
export type Dict = Record<string, string>;

export function getDict(lang: Lang): Dict {
  return { ...(dictionaries[defaultLang] as Dict), ...(dictionaries[lang] as Dict) };
}

export function useT(lang: Lang) {
  const d = getDict(lang);
  return (key: string) => d[key] ?? key;
}
