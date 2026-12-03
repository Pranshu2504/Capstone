export const SCREENS = ['home', 'closet', 'ask', 'mirror', 'me', 'plan', 'picks', 'friends', 'foryou', 'connect', 'details', 'interview'] as const;

export const ACTION_TYPES = [
  'navigate',
  'closet_show',
  'suggest',
  'wear_today',
  'try_on',
  'check_fit',
  'set_size',
  'set_status',
  'fit_feedback',
  'laundry_done',
  'mirror_connect',
  'mirror_view',
  'mirror_clear',
  'mirror_snapshot',
  'compare',
  'mirror_disconnect',
  'add_clothes',
  'plan_day',
  'delete_item',
  'theme',
  'edit_item',
  'set_profile',
  'tell',
  'delete_plan',
  'next_look',
  'wear_suggested',
  'try_suggested',
  'try_today',
  'mark_worn',
  'reminder',
  'share_look',
  'photo_background',
  'mirror_prompt',
  'like_today',
  'go_back',
  'hands_free',
  'repeat',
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
  /** The rules didn't really understand: worth asking the AI, if there is one. */
  unsure?: boolean;
}

/** What "it" and "that one" refer to. */
export interface Context {
  lastItemIds?: string[];
}

export const PROFILE_FIELDS = ['name', 'topSize', 'bottomSize', 'shoeSize', 'heightCm', 'weightKg', 'chestCm', 'waistCm', 'city', 'fitPreference'] as const;
export const TELL = ['today', 'plans', 'weather', 'time', 'date', 'laundry', 'most_worn', 'never_worn', 'replies', 'count'] as const;
export const ITEM_FIELDS = ['name', 'category', 'colour', 'brand'] as const;

export interface Piece {
  id: string;
  name: string;
  category: string;
  colorName: string;
  fabric: string;
  status?: string;
}

export interface Turn {
  role: 'user' | 'zora';
  text: string;
}
