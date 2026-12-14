import { Component, Input } from '@angular/core';

const PATHS: Record<string, string> = {
  dashboard: 'M3 13h8V3H3v10Zm10 8h8V11h-8v10ZM3 21h8v-6H3v6Zm10-18v6h8V3h-8Z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5V8Zm-9 2.7L5.5 7.2 12 3.5l6.5 3.7L12 10.7ZM5 9.2l6 3.3v6.3l-6-3.3V9.2Zm8 9.6v-6.3l6-3.3v6.3l-6 3.3Z',
  cart: 'M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM3 3h2.2l2.6 11.2A2 2 0 0 0 9.8 16h9.4v-2H9.8L9.4 12H19l2-7H6.1L5.5 3H3Z',
  receipt: 'M6 2h12a1 1 0 0 1 1 1v19l-3-2-2 2-2-2-2 2-2-2-3 2V3a1 1 0 0 1 1-1Zm2 4v2h8V6H8Zm0 4v2h8v-2H8Zm0 4v2h5v-2H8Z',
  truck: 'M3 5h11v9H3V5Zm12 3h3.5l3.5 4v4h-7V8ZM6.5 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm11 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  bell: 'M12 2a6 6 0 0 0-6 6v3.6L4 15v1h16v-1l-2-3.4V8a6 6 0 0 0-6-6Zm-2 16a2 2 0 1 0 4 0h-4Z',
  chart: 'M4 20V10h4v10H4Zm6 0V4h4v16h-4Zm6 0v-7h4v7h-4Z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm9 4-.2 2.1 2 1.6-2 3.4-2.4-.8a7 7 0 0 1-1.8 1l-.5 2.5h-4l-.5-2.5a7 7 0 0 1-1.8-1l-2.4.8-2-3.4 2-1.6L3 12l.2-2.1-2-1.6 2-3.4 2.4.8a7 7 0 0 1 1.8-1L8 2.2h4l.5 2.5a7 7 0 0 1 1.8 1l2.4-.8 2 3.4-2 1.6L21 12Z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 1a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1H2Zm14 0v-1a6 6 0 0 0-2.2-4.6A5 5 0 0 1 22 18v2h-6Z',
  logout: 'M10 3H4v18h6v-2H6V5h4V3Zm4.6 4.6L19 12l-4.4 4.4-1.4-1.4 2-2H9v-2h6.2l-2-2 1.4-1.4Z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z',
  search: 'M10 3a7 7 0 1 0 4.2 12.6l4.1 4.1 1.4-1.4-4.1-4.1A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z',
  trash: 'M9 3h6l1 2h4v2H4V5h4l1-2ZM6 8h12l-1 13H7L6 8Zm4 3v7h1.5v-7H10Zm3 0v7h1.5v-7H13Z',
  edit: 'M4 17.2 15.4 5.8l2.8 2.8L6.8 20H4v-2.8Zm13.6-12.6 1.4-1.4a1 1 0 0 1 1.4 0l1.4 1.4a1 1 0 0 1 0 1.4l-1.4 1.4-2.8-2.8Z',
  print: 'M7 3h10v4H7V3Zm-3 6h16a1 1 0 0 1 1 1v7h-4v4H7v-4H3v-7a1 1 0 0 1 1-1Zm5 6v4h6v-4H9Z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4 6.4 5Z',
  check: 'M9.6 17.6 4 12l1.4-1.4 4.2 4.2 9-9L20 7.2 9.6 17.6Z',
  alert: 'M12 2 1 21h22L12 2Zm-1 7h2v7h-2V9Zm0 9h2v2h-2v-2Z',
  download: 'M11 3h2v9h3.5L12 17.5 7.5 12H11V3ZM4 19h16v2H4v-2Z',
  upload: 'M11 17V8H7.5L12 3.5 16.5 8H13v9h-2ZM4 19h16v2H4v-2Z',
  minus: 'M5 11h14v2H5v-2Z',
  store: 'M4 4h16l1 5a3 3 0 0 1-3 3 3 3 0 0 1-2.5-1.3A3 3 0 0 1 13 12a3 3 0 0 1-2.5-1.3A3 3 0 0 1 8 12a3 3 0 0 1-2.5-1.3A3 3 0 0 1 3 9l1-5Zm1 9.9V20h6v-5h2v5h6v-6.1a4.9 4.9 0 0 1-4-1 4.9 4.9 0 0 1-6 0 4.9 4.9 0 0 1-4 1Z',
  shield: 'M12 2 4 5v7c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V5l-8-3Zm-1 13-3-3 1.4-1.4L11 12.2l4.6-4.6L17 9l-6 6Z',
  menu: 'M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h16v2H4v-2Z',
  filter: 'M3 5h18v2l-7 7v6l-4-2v-4L3 7V5Z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 5v5.6l4 2.3-1 1.7-5-2.9V7h2Z',
  wallet: 'M3 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1h1a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Zm14 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
  pill: 'M8.5 3a5.5 5.5 0 0 1 3.9 9.4l-6 6A5.5 5.5 0 0 1 2.5 10.5l6-6A5.5 5.5 0 0 1 8.5 3Zm-2.1 8.4a3.5 3.5 0 1 0 4.9 4.9l-4.9-4.9Z',
};

@Component({
  selector: 'app-icon',
  template: `<svg [attr.width]="size" [attr.height]="size" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="path"/></svg>`,
  styles: [':host{display:inline-flex;align-items:center;justify-content:center}'],
})
export class Icon {
  @Input() name = 'box';
  @Input() size = 18;
  get path(): string { return PATHS[this.name] ?? PATHS['box']; }
}
