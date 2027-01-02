/** Messages people send to a business: what they want, and how urgent it is. Used when AI is not there, and to check it. */
export const INTENTS = ['lead', 'support', 'feedback', 'spam', 'other'] as const;
export type Intent = (typeof INTENTS)[number];
export const INBOX_CHANNELS = ['Instagram', 'Facebook', 'WhatsApp', 'TikTok', 'LinkedIn', 'YouTube', 'X', 'Email', 'Website', 'Other'] as const;
export const MAX_MESSAGE = 3000;
export const MAX_REPLY = 1500;

const SPAM = /\b(bitcoin|crypto|forex|casino|viagra|onlyfans|seo services?|buy followers|more followers|grow your (?:instagram|page|account)|promote (?:it|this) on|check your dm|investment opportunity|earn \$?\d+ (?:daily|a day|per day))\b|acheter des abonnés|(?:https?:\/\/\S+[\s\S]*){3}/iu;
const URGENT = /\b(lawyer|legal action|sue|police|fraud|scam|stolen|hacked|injur\w*|hospital|allerg\w*|poison\w*|food poisoning|dangerous|urgent\w*|emergency|immediately|refund|avocat|plainte|arnaque|escroquerie|police|hôpital|blessé\w*|intoxication|dangereu\w*|urgence|immédiatement|rembours\w*)\b|محامي|شكاية|نصب|احتيال|شرطة|مستشفى|تسمم|خطير|عاجل|مستعجل|استرجاع|رجعو ليا فلوسي/iu;
const LEAD = /\b(price|prices|how much|cost|quote|book|booking|appointment|available|availability|order|buy|deliver\w*|open(?:ing)? hours|do you (?:have|sell|offer|ship)|interested|prix|combien|tarifs?|devis|réserv\w*|rendez-vous|disponib\w*|commander|acheter|livr\w*|intéressé\w*|chhal|bch7al|bchhal|taman|nachri|wach kayn|kayn)\b|بكم|بشحال|شحال|الثمن|ثمن|السعر|سعر|نحجز|حجز|موعد|طلب|نشري|شراء|توصيل|واش كاين|متوفر/iu;
const SUPPORT = /\b(problem|issue|broken|doesn'?t work|not working|wrong|late|missing|never arrived|complain\w*|disappointed|help|how do i|cancel|exchange|return|problème|cassé|ne marche pas|ne fonctionne pas|en retard|manqu\w*|jamais reçu|réclamation|déçu\w*|aide|annuler|échanger|retour|mochkil)\b|مشكل|خاسر|مكسور|ما خدامش|لا يعمل|تأخر|ما وصلنيش|لم يصل|مساعدة|إلغاء|تبديل|خايب/iu;
const FEEDBACK = /\b(thank you|thanks|love (?:it|this|your)|great|amazing|beautiful|excellent|merci|bravo|magnifique|super|j'adore)\b|شكرا|رائع|ممتاز|زوين|تبارك الله|❤|😍|👏|🔥/iu;

export function guessIntent(text: string): { intent: Intent; urgent: boolean } {
  const spam = SPAM.test(text);
  const intent: Intent = spam ? 'spam' : SUPPORT.test(text) ? 'support' : LEAD.test(text) ? 'lead' : URGENT.test(text) ? 'support' : FEEDBACK.test(text) ? 'feedback' : 'other';
  return { intent, urgent: !spam && isUrgent(text) };
}
/** AI may find more that is urgent, but never less than these words. */
export const isUrgent = (text: string) => URGENT.test(text);

const languageOf = (text: string): 'ar' | 'fr' | 'en' =>
  /\p{Script=Arabic}/u.test(text) ? 'ar' : /\b(bonjour|bonsoir|salut|merci|je|vous|est-ce|combien|prix|le|la|les|une?|des|pour|avec|svp)\b/iu.test(text) ? 'fr' : 'en';

const GREETING = { en: (n: string) => (n ? `Hello ${n},` : 'Hello,'), fr: (n: string) => (n ? `Bonjour ${n},` : 'Bonjour,'), ar: (n: string) => (n ? `مرحبا ${n}،` : 'مرحبا،') };
const BODY: Record<'en' | 'fr' | 'ar', Record<Intent, string>> = {
  en: { lead: 'thank you for your interest. We will look at your question and get back to you.', support: 'thank you for telling us. We are sorry about this. We will look into it and get back to you.', feedback: 'thank you for your kind message!', other: 'thank you for your message. We will get back to you.', spam: '' },
  fr: { lead: 'merci pour votre intérêt. Nous regardons votre question et revenons vers vous.', support: 'merci de nous le signaler. Nous en sommes désolés. Nous vérifions et revenons vers vous.', feedback: 'merci pour votre gentil message !', other: 'merci pour votre message. Nous revenons vers vous.', spam: '' },
  ar: { lead: 'شكرا لاهتمامك. سننظر في سؤالك ونعود إليك.', support: 'شكرا لإخبارنا، ونعتذر عن ذلك. سنتحقق من الأمر ونعود إليك.', feedback: 'شكرا على رسالتك اللطيفة!', other: 'شكرا على رسالتك. سنعود إليك.', spam: '' },
};
/** Promises nothing but an answer. */
export function templateReply(text: string, name: string, intent: Intent): string {
  const lang = languageOf(text);
  const body = BODY[lang][intent];
  const first = name.trim().split(/\s+/)[0]?.replace(/^@.*/, '') ?? '';
  return body && `${GREETING[lang](first)}\n\n${body}`;
}

/** Several pasted messages: an empty line between them, and "Name:" in front where it is known. */
export function splitPasted(raw: string, max = 20): Array<{ author: string; text: string }> {
  return raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, max)
    .map((b) => {
      const named = /^([^\n:]{1,40}):\s+([\s\S]+)$/.exec(b);
      return named && !/https?$/i.test(named[1]) ? { author: named[1].trim(), text: named[2].trim().slice(0, MAX_MESSAGE) } : { author: '', text: b.slice(0, MAX_MESSAGE) };
    });
}
