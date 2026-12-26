const DEFAULT_TIME_ZONE = 'Asia/Shanghai';

export function formatEventDate(
  date: Date,
  locale: string,
  timeZone = DEFAULT_TIME_ZONE,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' },
) {
  return date.toLocaleDateString(locale, { ...options, timeZone });
}

export function formatEventTimeRange(start: Date, end: Date, timeZone = DEFAULT_TIME_ZONE) {
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const startDay = formatEventDate(start, 'zh-CN', timeZone);
  const endDay = formatEventDate(end, 'zh-CN', timeZone);
  const endLabel = startDay === endDay ? formatter.format(end) : `${endDay} ${formatter.format(end)}`;
  return `${formatter.format(start)}–${endLabel}`;
}

type Registration = { status: 'open' | 'waitlist' | 'closed' | 'archived'; deadline?: Date };

type EventRegistration = { endDate: Date; registration: Registration };

export function registrationStatus({ endDate, registration }: EventRegistration, now = Date.now()) {
  const { status } = registration;
  return (status === 'open' || status === 'waitlist') && endDate.getTime() < now ? 'archived' : status;
}

export function acceptsRegistrations(data: EventRegistration) {
  const status = registrationStatus(data);
  return status === 'open' || status === 'waitlist';
}

type EventOrganization = { name: string; logo?: string };

export function eventCredits(data?: {
  organizers: EventOrganization[];
  coOrganizers: string[];
  partnerLogos: EventOrganization[];
  partners: string[];
}) {
  const hosts = data?.organizers.length ? data.organizers : [{ name: 'T Salon' }];
  const coOrganizers = data?.coOrganizers ?? [];
  const logos = data?.partnerLogos ?? [];
  const partners = [
    ...logos,
    ...(data?.partners ?? []).filter((name) => !logos.some((p) => p.name === name)).map((name) => ({ name })),
  ];
  return { hosts, coOrganizers, partners };
}

export function getEventState(endDate: Date, registration: Registration, now = Date.now()) {
  const ended = endDate.getTime() <= now || registration.status === 'archived';
  const deadlinePassed = registration.deadline !== undefined && registration.deadline.getTime() <= now;
  const status = ended ? 'ended' : deadlinePassed ? 'closed' : registration.status;
  return { status, ended, registrationOpen: status === 'open' || status === 'waitlist' };
}

export function getVisibleEventFaq<T extends { question: string; answer: string }>(faq: T[], registrationOpen: boolean): T[] {
  if (registrationOpen) return faq;
  return faq.filter(({ question }) => {
    // Explicit historical questions remain useful in the archive.
    if (/当时|曾经|当年|历史|at the time|previous/i.test(question)) return true;
    return !/(?:如何|怎么|怎样|哪里|在哪|何时|什么时候|还能|能否).{0,16}(?:报名|预约|参加)|(?:报名|预约).{0,16}(?:方式|入口|链接|截止|时间)|地址.*(?:什么时候|何时)|准备什么.*参加|\b(?:how|where|when|can).*\b(?:register|registration|sign up|attend)|\bwhat.*\b(?:bring|prepare).*\b(?:attend|event|join)|\bwhen.*\b(?:get|receive).*\baddress/i.test(question);
  });
}

const KNOWN_ORG_URLS: Record<string, string> = {
  'T Salon': 'https://www.tsalon.tech/',
  'T 技术沙龙': 'https://www.tsalon.tech/',
  '记忆张量 MemTensor': 'https://memos.openmem.net/',
  'MemTensor (MemOS)': 'https://memos.openmem.net/',
  Datawhale: 'https://www.datawhale.cn/',
  OpenBuild: 'https://openbuild.xyz/',
  '商汤小浣熊 Raccoon Work': 'https://xiaohuanxiong.com/',
  'Raccoon Work (SenseTime)': 'https://xiaohuanxiong.com/',
};

export interface EventJsonLdInput {
  en: boolean;
  origin: string;
  pageUrl: string;
  name: string;
  description: string;
  startDate: string;
  endDate?: string;
  updatedAt?: string;
  isOpen: boolean;
  isOnline: boolean;
  city?: string;
  placeLine?: string;
  cover?: string;
  hosts: Array<{ name: string }>;
  coOrganizers: string[];
  guests: Array<{ name: string; role?: string }>;
  speakers: Array<{ name: string; role?: string; url?: string }>;
  tickets: Array<{ name: string; price: number }>;
  sourceUrl?: string;
}

export function buildEventStructuredData(input: EventJsonLdInput): Record<string, unknown> {
  const {
    en,
    origin,
    pageUrl,
    name,
    description,
    startDate,
    endDate,
    updatedAt,
    isOpen,
    isOnline,
    city,
    placeLine,
    cover,
    hosts,
    coOrganizers,
    guests,
    speakers,
    tickets,
    sourceUrl,
  } = input;

  const orgUrlFor = (orgName: string) => KNOWN_ORG_URLS[orgName] ?? pageUrl;
  const seenOrgs = new Set<string>();
  const organizers = [...hosts.map((h) => h.name), ...coOrganizers]
    .filter((orgName) => {
      if (!orgName || seenOrgs.has(orgName)) return false;
      seenOrgs.add(orgName);
      return true;
    })
    .map((orgName) => ({
      '@type': 'Organization',
      name: orgName,
      url: orgUrlFor(orgName),
    }));

  if (organizers.length === 0) {
    organizers.push({ '@type': 'Organization', name: 'T Salon', url: `${origin}/` });
  }

  const performers: Record<string, unknown>[] =
    guests.length > 0
      ? guests.map((g) => ({
          '@type': 'Person',
          name: g.name,
          ...(g.role ? { jobTitle: g.role } : {}),
        }))
      : speakers.length > 0
        ? speakers.map((s) => ({
            '@type': 'Person',
            name: s.name,
            ...(s.role ? { jobTitle: s.role } : {}),
            ...(s.url ? { url: s.url } : {}),
          }))
        : [
            {
              '@type': 'PerformingGroup',
              name: en ? 'T Salon Community Speakers & Builders' : 'T Salon 社区分享嘉宾与参赛开发者',
            },
          ];

  const startMs = Date.parse(startDate);
  const updatedMs = updatedAt ? Date.parse(updatedAt) : NaN;
  const validFromDate =
    Number.isFinite(updatedMs) && (!Number.isFinite(startMs) || updatedMs < startMs)
      ? new Date(updatedMs)
      : Number.isFinite(startMs)
        ? new Date(startMs - 21 * 86_400_000)
        : new Date('2026-12-23T00:00:00Z');
  const validFrom = validFromDate.toISOString();

  const offers =
    tickets.length > 0 && sourceUrl
      ? tickets.map((tk) => ({
          '@type': 'Offer',
          name: tk.name,
          price: tk.price,
          priceCurrency: 'CNY',
          availability: isOpen ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
          validFrom,
          url: sourceUrl,
        }))
      : sourceUrl
        ? [
            {
              '@type': 'Offer',
              price: 0,
              priceCurrency: 'CNY',
              availability: isOpen ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
              validFrom,
              url: sourceUrl,
            },
          ]
        : undefined;

  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name,
    description,
    startDate,
    ...(endDate ? { endDate } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    url: pageUrl,
    eventAttendanceMode: isOnline
      ? 'https://schema.org/OnlineEventAttendanceMode'
      : 'https://schema.org/OfflineEventAttendanceMode',
    location: placeLine
      ? {
          '@type': 'Place',
          name: placeLine,
          address: {
            '@type': 'PostalAddress',
            streetAddress: placeLine,
            addressLocality: city || '',
            addressCountry: 'CN',
          },
        }
      : { '@type': 'VirtualLocation', name: 'T Salon Online', url: pageUrl },
    organizer: organizers.length > 1 ? organizers : organizers[0],
    performer: performers.length > 1 ? performers : performers[0],
    ...(offers ? { offers: offers.length > 1 ? offers : offers[0] } : {}),
    image: [cover ? `${origin}${cover}` : `${origin}/images/share-logo.jpg`],
  };
}
