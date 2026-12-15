import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface PickOption { value: string; label: string; hint?: string; }

/** تبسيط الحروف العربية للمقارنة في البحث */
function norm(s: string): string {
  return (s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .trim()
    .toLowerCase();
}

/**
 * اختيار بالكتابة أو البحث — بديل القوائم المنسدلة.
 * تكتب جزء من الاسم، بتظهر المطابقات، وتختار بالسهم + إنتر أو بالضغط.
 * لو النص مش مطابق لأي اختيار، بيرجع لآخر اختيار صحيح (مفيش قيمة غلط).
 */
@Component({
  selector: 'app-picker',
  imports: [FormsModule],
  template: `
    <div class="picker">
      <input
        [ngModel]="text()"
        (ngModelChange)="onType($event)"
        (focus)="open.set(true)"
        (blur)="onBlur()"
        (keydown)="onKey($event)"
        [placeholder]="placeholder || 'اكتب للبحث…'"
        autocomplete="off"
        spellcheck="false">
      @if (open() && filtered().length) {
        <ul class="picker-list" role="listbox">
          @for (o of filtered(); track o.value; let i = $index) {
            <li role="option" [class.active]="i === active()" (mousedown)="pick(o)" (mouseenter)="active.set(i)">
              <span>{{ o.label }}</span>
              @if (o.hint) { <span class="tiny muted">{{ o.hint }}</span> }
            </li>
          }
        </ul>
      }
      @if (open() && !filtered().length && text()) {
        <div class="picker-empty">مفيش نتائج مطابقة</div>
      }
    </div>
  `,
  styles: [`
    .picker{position:relative;width:100%}
    .picker input{width:100%}
    .picker-list{position:absolute;z-index:20;inset-inline:0;top:calc(100% + 4px);max-height:240px;overflow-y:auto;margin:0;padding:4px;list-style:none;background:#fff;border:1px solid var(--border);border-radius:12px;box-shadow:0 18px 40px -18px rgba(15,23,42,.4)}
    .picker-list li{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:8px;font-size:13px;cursor:pointer}
    .picker-list li.active{background:var(--brand-soft,#e6f4f2);color:#0f766e;font-weight:700}
    .picker-empty{position:absolute;z-index:20;inset-inline:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--border);border-radius:10px;padding:8px 10px;font-size:12px;color:#64748b}
  `],
})
export class Picker implements OnChanges {
  @Input() options: PickOption[] = [];
  @Input() value = '';
  @Input() placeholder = '';
  @Output() valueChange = new EventEmitter<string>();

  text = signal('');
  open = signal(false);
  active = signal(0);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value'] || changes['options']) {
      const hit = this.options.find(o => o.value === this.value);
      this.text.set(hit ? hit.label : '');
    }
  }

  filtered(): PickOption[] {
    const q = norm(this.text());
    if (!q) return this.options.slice(0, 40);
    return this.options.filter(o => norm(o.label).includes(q)).slice(0, 40);
  }

  onType(v: string): void {
    this.text.set(v);
    this.open.set(true);
    this.active.set(0);
    // مسح النص معناه «كل الاختيارات»
    if (!v.trim() && this.options.some(o => o.value === '')) this.valueChange.emit('');
  }

  onKey(e: KeyboardEvent): void {
    const list = this.filtered();
    if (e.key === 'ArrowDown') { e.preventDefault(); this.open.set(true); this.active.set(Math.min(this.active() + 1, list.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); this.active.set(Math.max(this.active() - 1, 0)); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const hit = list[this.active()];
      if (hit) this.pick(hit);
      return;
    }
    if (e.key === 'Escape') { this.open.set(false); this.reset(); }
  }

  onBlur(): void {
    setTimeout(() => {
      this.open.set(false);
      // لو النص مش اختيار صحيح، نرجّع آخر قيمة
      const typed = norm(this.text());
      const hit = this.options.find(o => norm(o.label) === typed);
      if (hit) this.pick(hit, false);
      else if (!this.text().trim() && this.options.some(o => o.value === '')) this.valueChange.emit('');
      else this.reset();
    }, 120);
  }

  pick(o: PickOption, emit = true): void {
    this.text.set(o.label);
    this.open.set(false);
    if (emit) this.valueChange.emit(o.value);
  }

  private reset(): void {
    const hit = this.options.find(o => o.value === this.value);
    this.text.set(hit ? hit.label : '');
  }
}
