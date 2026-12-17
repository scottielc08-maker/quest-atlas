export type Priority = "low" | "medium" | "high" | "critical";
export type MissionStatus = "active" | "pending" | "completed";
export type BuiltInIcon = "heart" | "star" | "house" | "food" | "flame" | "zap" | "shield" | "car" | "book" | "compass" | "trophy" | "crosshair" | "money" | "disco" | "person" | "appointment" | "eye";
/** A built-in glyph, or 1–3 custom letters stored as "txt:AB". */
export type IconName = BuiltInIcon | `txt:${string}`;
export type ScheduleType = "single" | "recurring" | "multiple";
export type Channel = "email" | "push";
export type ReminderInterval = "at_deadline" | "15m" | "1h" | "6h" | "1d" | "3d" | "1w";

export interface Category {
  id: string;
  user_id: string;
  name: string;
  color: string;
  icon: IconName;
  custom_icon: string | null;
  hidden_from: string[];
  created_at: string;
}

export interface Mission {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category_id: string | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  map_x: number;
  map_y: number;
  priority: Priority;
  status: MissionStatus;
  due_date: string | null;
  end_date: string | null;
  all_day: boolean;
  timezone: string;
  schedule_type: ScheduleType;
  recurrence_freq: "weekly" | "monthly" | null;
  recurrence_weekdays: number[];
  recurrence_month_days: number[];
  extra_dates: string[];
  profile_id: string | null;
  place_id: string | null;
  include_in_upcoming: boolean;
  is_deadline: boolean;
  next_occurrence: string | null;
  is_event: boolean;
  has_photo: boolean;
  reminder_channels: Channel[];
  reminder_intervals: ReminderInterval[];
  cost: number | null;
  poster_image: string | null;
  hidden_from: string[];
  created_at: string;
  updated_at: string;
}

export interface CalendarEntry {
  mission_id: string;
  title: string;
  at: string;
  end: string | null;
  all_day: boolean;
  is_deadline: boolean;
  category_id: string | null;
  priority: string;
}

export interface MissionPhoto {
  photo: string;
}

export interface Notification {
  id: string;
  user_id: string;
  mission_id: string;
  share_id: string | null;
  title: string;
  message: string;
  level: "warning" | "urgent" | "overdue";
  delivery_channel: "in_app" | "email" | "push";
  reminder_interval: ReminderInterval | null;
  occurrence: string | null;
  created_at: string;
  read: boolean;
}

export interface PosterExtraction {
  title: string;
  description: string;
  location: string;
  event_type: string;
  cost: number | null;
  date: string;
  start_time: string;
  end_time: string;
  due_date: string | null;
  confidence: number;
}

export interface Profile { id: string; user_id: string; name: string; heart_color: string; created_at: string }

export interface Place { id: string; user_id: string; name: string; address: string; latitude: number; longitude: number; color: string; hidden_from: string[]; created_at: string }

export interface Stat {
  id: string;
  user_id: string;
  name: string;
  icon: IconName;
  color: string;
  timer_minutes: number;
  completions: number;
  thresholds: number[];
  timer_started_at: string | null;
  paused_remaining: number | null;
  last_activity_at: string | null;
  created_at: string;
  level: number;
  progress: number;
  needed: number;
}

export interface PushConfig { public_key: string; subscribed: boolean }

export type AlertPref = "push" | "email" | "both" | "none";

export interface FriendSettings {
  name: string;
  color: string;
  icon: IconName;
  allow_map: boolean;
  allow_location: boolean;
  allow_calendar: boolean;
  allow_missions: boolean;
  alert: AlertPref;
}

export interface Friend extends FriendSettings {
  id: string;
  user_id: string;
  friend_user_id: string;
  setup_done: boolean;
  created_at: string;
}

export type FriendPatch = Partial<FriendSettings> & { setup_done?: boolean };

export interface FriendInvite {
  token: string;
  expires_at: string;
}

export interface LocationStatus {
  sharing: boolean;
  updated_at: string | null;
}

export interface FriendLocation {
  friend_id: string;
  name: string;
  color: string;
  icon: IconName;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  updated_at: string;
}

export interface FriendView {
  friend: Friend;
  can_map: boolean;
  can_calendar: boolean;
  can_send: boolean;
  categories: Category[];
  missions: Mission[];
  places: Place[];
}

export type ShareKind = "suggest" | "invite";

export interface ShareMission {
  title: string;
  description: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  due_date: string | null;
  end_date: string | null;
  all_day: boolean;
  timezone: string;
  cost: number | null;
  priority: Priority;
}

export interface ShareCreate {
  kind: ShareKind;
  appreciate: boolean;
  mission_id?: string | null;
  mission?: Partial<ShareMission> & { title: string };
  message: string;
  group_id?: string | null;
}

export interface Share {
  id: string;
  kind: ShareKind;
  status: "pending" | "accepted" | "denied";
  mission: ShareMission;
  created_at: string;
}

export interface IncomingShare {
  id: string;
  kind: ShareKind;
  appreciate: boolean;
  message: string;
  mission: ShareMission;
  created_at: string;
  friend_id: string;
  sender_name: string;
  sender_color: string;
  sender_icon: IconName;
}

export interface ShareResult {
  status: "pending" | "accepted" | "denied";
  mission_id: string | null;
}

export interface SentShare {
  id: string;
  group_id: string | null;
  source_mission_id: string | null;
  kind: ShareKind;
  title: string;
  status: "pending" | "accepted" | "denied";
  note: string;
  created_at: string;
  responded_at: string | null;
  friend_id: string | null;
  recipient_name: string;
  recipient_color: string;
  recipient_icon: IconName;
}
