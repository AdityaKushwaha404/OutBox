export type Service =
  | "dashboard"
  | "api"
  | "database"
  | "queue"
  | "worker"
  | "mail"
  | "search"
  | "slack";

export const cycleSeconds = 24;
export const playbackRate = 0.8;
export const duration = cycleSeconds / playbackRate + "s";

export interface Handoff {
  route:
    | "submit"
    | "save"
    | "enqueue"
    | "due"
    | "records"
    | "smtp"
    | "search"
    | "alert";
  symbol:
    "mail" | "document" | "clock" | "shield" | "check" | "search" | "bell";
  receiver: Service;
  start: number;
  end: number;
  caption: string;
}

export const handoffs: Handoff[] = [
  {
    route: "submit",
    symbol: "mail",
    receiver: "api",
    start: 0.25,
    end: 2.15,
    caption: "The dashboard sends the recipients and start time to Express.",
  },
  {
    route: "save",
    symbol: "document",
    receiver: "database",
    start: 2.45,
    end: 4.35,
    caption: "Express saves the emails and their schedules together.",
  },
  {
    route: "enqueue",
    symbol: "clock",
    receiver: "queue",
    start: 4.65,
    end: 6.65,
    caption: "The worker adds one job to Redis for each recipient.",
  },
  {
    route: "due",
    symbol: "clock",
    receiver: "worker",
    start: 7,
    end: 9.05,
    caption: "When an email is due, the worker picks up its job.",
  },
  {
    route: "records",
    symbol: "shield",
    receiver: "database",
    start: 9.35,
    end: 11.15,
    caption: "The worker checks the sender’s hourly limit and spacing.",
  },
  {
    route: "smtp",
    symbol: "mail",
    receiver: "mail",
    start: 11.45,
    end: 13.55,
    caption: "The worker sends the email to the Ethereal test inbox.",
  },
  {
    route: "records",
    symbol: "check",
    receiver: "database",
    start: 13.9,
    end: 15.85,
    caption: "The worker saves the result so you can open the email preview.",
  },
  {
    route: "search",
    symbol: "search",
    receiver: "search",
    start: 16.4,
    end: 18.95,
    caption: "Elasticsearch finds matching emails when you search the mailbox.",
  },
  {
    route: "alert",
    symbol: "bell",
    receiver: "slack",
    start: 19.65,
    end: 22.3,
    caption:
      "Slack can alert your channel when a sender reaches the hourly limit.",
  },
];

// SVG keyTimes are fractions of the same repeat interval for the entire map.
export function keyTimes(...seconds: number[]) {
  return seconds.map((time) => (time / cycleSeconds).toFixed(5)).join(";");
}
