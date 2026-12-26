export type PanelTab = 'episodes' | 'subtitles' | 'settings';
export type EndState = 'none' | 'auto' | 'ended';

export interface AudioUiTrack {
  id: string;
  label: string;
  lang?: string;
}

export interface PlayerRouteState {
  animeId?: string;
  seasonId?: string;
  animeTitle?: string;
  autoPlay?: boolean;
}
