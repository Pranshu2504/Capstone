export const SCREENS = ['home', 'closet', 'ask', 'mirror', 'me', 'plan', 'picks', 'friends', 'foryou', 'connect', 'details', 'interview'] as const;

export const ACTION_TYPES = [
  'navigate',
  'closet_show',
  'suggest',
  'wear_today',
  'try_on',
  'check_fit',
  'set_size',
  'mirror_connect',
  'mirror_view',
  'mirror_clear',
  'mirror_snapshot',
  'mirror_disconnect',
  'add_clothes',
  'plan_day',
  'delete_item',
  'theme',
  'sign_out',
  'stop_listening',
] as const;

export interface Action {
  type: (typeof ACTION_TYPES)[number];
  target?: string;
  text?: string;
  itemIds?: string[];
  date?: string;
}

export interface Command {
  reply: string;
  actions: Action[];
}

export interface Piece {
  id: string;
  name: string;
  category: string;
  colorName: string;
  fabric: string;
}

export interface Turn {
  role: 'user' | 'zora';
  text: string;
}
