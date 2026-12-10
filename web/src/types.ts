export interface Sender {
  id: string;
  name: string;
  email: string;
}
export interface User {
  name: string;
  email: string;
  avatar: string | null;
  slack_channel: string | null;
  slack_team: string | null;
}
export interface Workspace {
  user: User;
  senders: Sender[];
  queueAdmin: boolean;
  minDelay: number;
  maxHourly: number;
}
export type Session = Workspace | { user: null };
export type View = "scheduled" | "sent";
export interface Email {
  id: string;
  recipient: string;
  subject: string;
  sender: string;
  status: "scheduled" | "sending" | "sent" | "failed";
  due_at: string;
  scheduled_at: string;
  finished_at: string | null;
  detail: string | null;
  preview_url: string | null;
}
export interface EmailPage {
  items: Email[];
  total: number;
  page: number;
  pageSize: number;
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api" + path, init);
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event("outbox:expired"));
    const data = await res.json().catch(() => ({}));
    throw new Error(
      data.error || "Could not reach the workspace. Please try again.",
    );
  }
  return res.status === 204 ? (undefined as T) : res.json();
}
