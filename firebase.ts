import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

/**
 * إعدادات Firebase لمشروع eh-pharmacy-system (خطة Spark المجانية).
 * الـapiKey هنا مش سر — هو معرّف عام للتطبيق، والحماية الحقيقية في قواعد Firestore
 * (كل قراءة/كتابة لازم تكون من مستخدم مسجّل دخول، والكتابة حسب الدور في users/{uid}).
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyDgHVmt6hA-cSwtHm3zlyXtkN6P0zkLxlE',
  authDomain: 'eh-pharmacy-system.firebaseapp.com',
  projectId: 'eh-pharmacy-system',
  storageBucket: 'eh-pharmacy-system.firebasestorage.app',
  messagingSenderId: '768842542411',
  appId: '1:768842542411:web:b574f6dc7ca9161d7a0cce',
};

export const fbApp = initializeApp(firebaseConfig);
export const fbAuth = getAuth(fbApp);
export const fbDb = getFirestore(fbApp);

/** اسم المستخدم في شاشة الدخول بيتحول لإيميل داخلي على الدومين ده */
export const EMAIL_DOMAIN = 'ehpharmacy.app';

export function emailFor(username: string): string {
  const u = (username || '').trim().toLowerCase();
  return u.includes('@') ? u : `${u}@${EMAIL_DOMAIN}`;
}
