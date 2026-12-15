import { ApplicationConfig, ErrorHandler, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { Auth } from './core/auth';
import { AppErrorHandler, installErrorLog } from './core/error-log';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // كل خطأ بيتسجل على الجهاز عشان نقدر نشوفه بعدين من شاشة المساعدة
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideAppInitializer(() => installErrorLog()),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    // نستنى Firebase Auth يرجّع الجلسة (لو موجودة) ويحمّل بيانات الصيدلية قبل أول شاشة
    provideAppInitializer(() => inject(Auth).init()),
  ],
};
