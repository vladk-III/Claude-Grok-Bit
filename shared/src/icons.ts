/** Line icons shared by the web and phone apps: paths on a 24 × 24 grid, drawn as strokes. */
export const ICONS = {
  chat: "M20.5 12a8.5 8.5 0 0 1-8.5 8.5H4l1.9-2.6A8.5 8.5 0 1 1 20.5 12Z",
  agents: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0",
  crews: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 19.5a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.4 14a6.5 6.5 0 0 1 3.1 5.5",
  apps: "M4 4h6.5v6.5H4ZM13.5 4H20v6.5h-6.5ZM4 13.5h6.5V20H4ZM13.5 13.5H20V20h-6.5Z",
  widget: "M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3ZM12 8.5v7M8.5 12h7",
  research: "M5 18.5v-14A1.5 1.5 0 0 1 6.5 3H18.5v14H6.5a1.5 1.5 0 0 0 0 3.5h12V17M9 7.5h5.5M9 11h5.5",
  routines: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2",
  local: "M7 7h10v10H7ZM10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  computer: "M4 5h16v11H4ZM9 20h6M12 16v4",
  download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14",
  menu: "M4 8h16M4 16h11",
  plus: "M12 5v14M5 12h14",
  compose: "M13 20h7M4 20l1-4L15.5 5.5a2.1 2.1 0 0 1 3 3L8 19l-4 1Z",
  send: "M12 19V5.5M6 11l6-6 6 6",
  stop: "M8 8h8v8H8Z",
  down: "M12 5v13.5M6 13l6 6 6-6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  close: "M6 6l12 12M18 6 6 18",
  back: "M14.5 6l-6 6 6 6",
  next: "M9.5 6l6 6-6 6",
  bolt: "M13 3 5 14h6l-1 7 8-11h-6l1-7Z",
} as const;

export type IconName = keyof typeof ICONS;
