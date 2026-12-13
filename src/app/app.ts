import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Toast } from './core/toast';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: `
    <router-outlet />
    @if (toast.message()) {
      <div class="toast" [class.ok]="toast.kind() === 'ok'" [class.err]="toast.kind() === 'err'">{{ toast.message() }}</div>
    }
  `,
})
export class App {
  toast = inject(Toast);
}

