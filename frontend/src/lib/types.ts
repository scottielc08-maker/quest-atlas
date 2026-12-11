export type Priority = "low" | "medium" | "high" | "critical";
export type MissionStatus = "active" | "pending" | "completed";
export type IconName = "heart" | "star" | "house" | "food" | "flame" | "zap" | "shield" | "car" | "book" | "compass" | "trophy" | "crosshair";
export type ReminderInterval = "at_deadline" | "15m" | "1h" | "6h" | "1d" | "3d" | "1w";

export interface Category {
  id: string;
  user_id: string;
  name: string;
  color: string;
  icon: IconName;
  custom_icon: string | null;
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
  reminder_channels: Array<"email">;
  reminder_intervals: ReminderInterval[];
  cost: number | null;
  poster_image: string | null;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  mission_id: string;
  title: string;
  message: string;
  level: "warning" | "urgent" | "overdue";
  delivery_channel: "in_app" | "email";
  reminder_interval: ReminderInterval | null;
  created_at: string;
  read: boolean;
}

export interface PosterExtraction {
  title: string;
  description: string;
  location: string;
  event_type: string;
  cost: number | null;
  due_date: string | null;
  confidence: number;
}
