import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Auth, Perm } from './auth';

export const authGuard: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  return auth.isLoggedIn() ? true : router.createUrlTree(['/welcome']);
};

export const adminGuard: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  return auth.can('settings') ? true : router.createUrlTree([auth.homePath()]);
};

export function permGuard(perm: Perm): CanActivateFn {
  return () => {
    const auth = inject(Auth);
    const router = inject(Router);
    return auth.can(perm) ? true : router.createUrlTree([auth.homePath()]);
  };
}
