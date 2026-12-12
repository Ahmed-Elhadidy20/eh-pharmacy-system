import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { Auth } from './core/auth';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    // نستنى Firebase Auth يرجّع الجلسة (لو موجودة) ويحمّل بيانات الصيدلية قبل أول شاشة
    provideAppInitializer(() => inject(Auth).init()),
  ],
};
