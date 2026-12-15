/**
 * مفاتيح التشغيل + أرقام التواصل.
 * أي حاجة جديدة بتتعمل «ورا فلاج» بتتقفل هنا، وبتتنشر على اللايف بس لما تتفتح.
 */

export const FLAGS = {
  /**
   * ربط حساب العميل بجوجل درايف بتاعه (بياناته تتحفظ على درايفه).
   * مقفول لحد ما قرار المعمارية يخلص — الكود جاهز وبيتفعّل من هنا بس.
   */
  driveLink: false,
};

/** مدة التجربة المجانية */
export const TRIAL_DAYS = 14;

/** رقم التواصل الرسمي — كل أزرار الواتساب في اللاندينج بتروح عليه */
export const WHATSAPP_NUMBER = '201000412617';
export const WHATSAPP_DISPLAY = '01000412617';

/** لينك واتساب برسالة جاهزة */
export function waLink(message: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}
