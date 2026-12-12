import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Toast {
  readonly message = signal('');
  readonly kind = signal<'ok' | 'err' | ''>('');
  private timer: ReturnType<typeof setTimeout> | null = null;

  show(msg: string, kind: 'ok' | 'err' = 'ok') {
    this.message.set(msg);
    this.kind.set(kind);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.message.set(''), 3200);
  }
}
