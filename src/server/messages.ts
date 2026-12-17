import { formatArea, formatKm } from '../shared/format.ts';
import type { Lang } from '../shared/types.ts';

export type PushKind = 'taken' | 'tip_taken' | 'wiped';

export interface PushNote {
  player_id: string;
  lang: Lang;
  kind: PushKind;
  actor: string;
  run_km: number;
  area_km2: number;
}

export function pushText(note: PushNote): { title: string; body: string } {
  const { lang, actor } = note;
  const km = formatKm(note.run_km, lang);
  const area = formatArea(note.area_km2, lang);
  if (lang === 'en') {
    const title = 'Hashirigaki';
    switch (note.kind) {
      case 'taken':
        return { title, body: `${actor} ran ${km} and took ${area} of your territory.` };
      case 'tip_taken':
        return { title, body: `${actor} took your tip. You'll continue from where your line survives.` };
      case 'wiped':
        return { title, body: `${actor} erased all of your line. Respawn anywhere you like.` };
    }
  }
  const title = 'ハシリガキ';
  switch (note.kind) {
    case 'taken':
      return { title, body: `「${actor}」が ${km} 走って、あなたの陣地を ${area} 取りました。` };
    case 'tip_taken':
      return { title, body: `「${actor}」に現在地を取られました。線が残っているところから再開します。` };
    case 'wiped':
      return { title, body: `「${actor}」に線をすべて消されました。好きな場所からリスポーンできます。` };
  }
}
