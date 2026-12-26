import { resolveEventCover } from './covers';
import type { CollectionEntry } from 'astro:content';
import { eventCredits, registrationStatus } from './event-display';
import { cityEn } from '../data/en';

export type AnyEventEntry = CollectionEntry<'events'> | CollectionEntry<'eventsEn'>;
export type FeedLocale = 'zh' | 'en';

export interface AgentEventRecord {
  id: string;
  title: string;
  tagline: string | null;
  summary: string;
  series: string;
  stopOrder: number | null;
  stopLabel: string | null;
  status: 'open' | 'waitlist' | 'closed' | 'archived';
  format: string;
  attendanceMode: 'offline' | 'online' | 'hybrid';
  city: string;
  citySlug: string;
  venue: string | null;
  address: string | null;
  startDate: string;
  endDate: string;
  timezone: string;
  freeTicketsAvailable: boolean;
  priceRange: string | null;
  tickets: Array<{
    name: string;
    price: number;
    currency: 'CNY';
    priceLabel: string;
    reviewRequired: boolean;
    note: string;
  }>;
  prizes: {
    pool: string;
    totalPool: string | null;
    note: string | null;
    items: Array<{ name: string; amount: string; detail: string }>;
  } | null;
  organizers: string[];
  partners: string[];
  observers: Array<{ name: string; handle: string | null; role: string; bio: string }>;
  prompts: Array<{ num: string; title: string; body: string }>;
  agenda: Array<{ time: string; title: string; description: string }>;
  faq: Array<{ question: string; answer: string }>;
  topics: string[];
  urls: {
    landing: string;
    alternateLocale: string;
    registration: string | null;
    markdown: string;
    ics: string;
    cover: string;
  };
}

const CITY_SLUG_MAP: Record<string, string> = {
  上海: 'shanghai',
  shanghai: 'shanghai',
  北京: 'beijing',
  beijing: 'beijing',
  海淀: 'beijing',
  深圳: 'shenzhen',
  shenzhen: 'shenzhen',
  广州: 'guangzhou',
  guangzhou: 'guangzhou',
  杭州: 'hangzhou',
  hangzhou: 'hangzhou',
  成都: 'chengdu',
  chengdu: 'chengdu',
  线上: 'online',
  online: 'online',
};

export function normalizeCitySlug(city?: string): string {
  if (!city) return 'online';
  const key = city.trim().toLowerCase();
  return CITY_SLUG_MAP[city.trim()] ?? CITY_SLUG_MAP[key] ?? (cityEn[city.trim()] ?? city).toLowerCase();
}

export function formatUtc8Iso(date: Date): string {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, '+08:00');
}

export function serializeAgentEvent(
  entry: AnyEventEntry,
  locale: FeedLocale,
  origin = 'https://www.tsalon.tech',
): AgentEventRecord {
  const en = locale === 'en';
  const prefix = en ? '/en' : '';
  const altPrefix = en ? '' : '/en';
  const d = entry.data;
  const { hosts, coOrganizers, partners } = eventCredits(d);
  const citySlug = normalizeCitySlug(d.city);
  const cityDisplay = d.city ? (en ? cityEn[d.city] ?? d.city : d.city) : en ? 'Online' : '线上';
  const tickets = (d.registration.tickets ?? []).map((tk) => ({
    name: tk.name,
    price: tk.price,
    currency: 'CNY' as const,
    priceLabel: tk.priceLabel,
    reviewRequired: tk.reviewRequired,
    note: tk.note,
  }));

  return {
    id: entry.id,
    title: d.title,
    tagline: d.tagline ?? null,
    summary: d.summary,
    series: d.series,
    stopOrder: d.stopOrder ?? null,
    stopLabel: d.stopLabel ?? null,
    status: registrationStatus(d),
    format: d.format,
    attendanceMode: d.attendanceMode,
    city: cityDisplay,
    citySlug,
    venue: d.venue ?? null,
    address: d.address ?? null,
    startDate: formatUtc8Iso(d.startDate),
    endDate: formatUtc8Iso(d.endDate),
    timezone: d.timezone || 'Asia/Shanghai',
    freeTicketsAvailable: tickets.some((tk) => tk.price === 0),
    priceRange: d.registration.priceRange ?? null,
    tickets,
    prizes: d.prizes
      ? {
          pool: d.prizes.pool,
          totalPool: d.prizes.totalPool ?? null,
          note: d.prizes.note ?? null,
          items: d.prizes.items,
        }
      : null,
    organizers: [...hosts.map(({ name }) => name), ...coOrganizers],
    partners: partners.map(({ name }) => name),
    observers: (d.guests ?? []).map((g) => ({
      name: g.name,
      handle: g.handle ?? null,
      role: g.role,
      bio: g.bio,
    })),
    prompts: d.prompts ?? [],
    agenda: d.agenda ?? [],
    faq: d.faq ?? [],
    topics: d.topics ?? [],
    urls: {
      landing: `${origin}${prefix}/events/${entry.id}/`,
      alternateLocale: `${origin}${altPrefix}/events/${entry.id}/`,
      registration: d.registration.url ?? null,
      markdown: `${origin}${prefix}/events/${entry.id}.md`,
      ics: `${origin}${prefix}/events/${entry.id}.ics`,
      cover: origin + resolveEventCover(entry.id, d).src,
    },
  };
}

export function buildEventsJsonPayload(
  entries: AnyEventEntry[],
  locale: FeedLocale,
  origin = 'https://www.tsalon.tech',
) {
  const en = locale === 'en';
  const prefix = en ? '/en' : '';
  const all = entries
    .filter((e) => e.id !== 'tchat-series-launch')
    .map((e) => serializeAgentEvent(e, locale, origin));

  const upcoming = all
    .filter((e) => e.status === 'open' || e.status === 'waitlist')
    .sort((a, b) => (a.stopOrder ?? 99) - (b.stopOrder ?? 99) || a.startDate.localeCompare(b.startDate));

  const past = all
    .filter((e) => e.status !== 'open' && e.status !== 'waitlist')
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  return {
    schemaVersion: '1.0',
    source: 'T Salon',
    locale: en ? 'en' : 'zh-CN',
    description: en
      ? 'Machine-readable developer events feed from T Salon (in-person hackathons, salons, and tech meetups in China). Use upcoming[] for currently open registrations.'
      : 'T Salon 开发者社区活动机器可读接口（含线下黑客松、技术沙龙与开放报名链接）。正在报名的活动见 upcoming 数组。',
    discovery: {
      eventsHub: `${origin}${prefix}/events/`,
      calendarIcs: `${origin}${prefix}/events.ics`,
      llmsTxt: `${origin}${prefix}/llms.txt`,
      mcpEndpoint: `${origin}/api/reset/mcp`,
      mcpTool: 'list_tsalon_events',
    },
    counts: {
      upcoming: upcoming.length,
      past: past.length,
      total: all.length,
    },
    upcoming,
    past,
  };
}

export function renderEventMarkdown(
  entry: AnyEventEntry,
  locale: FeedLocale,
  origin = 'https://www.tsalon.tech',
): string {
  const en = locale === 'en';
  const rec = serializeAgentEvent(entry, locale, origin);
  const lines: string[] = [
    `# ${rec.title}`,
    '',
    ...(rec.tagline ? [`> ${rec.tagline}`, ''] : []),
    rec.summary,
    '',
    en ? '## Key Facts' : '## 核心信息',
    `- ${en ? 'Status' : '状态'}: ${rec.status === 'open' ? (en ? 'Open for registration' : '正在报名') : rec.status}`,
    `- ${en ? 'Date & Time' : '时间'}: ${rec.startDate} ~ ${rec.endDate} (${rec.timezone})`,
    `- ${en ? 'City & Venue' : '城市与地点'}: ${rec.city}${rec.address ? ` — ${rec.address}` : rec.venue ? ` — ${rec.venue}` : ''}`,
    `- ${en ? 'Format' : '形式'}: ${rec.format} (${rec.attendanceMode})`,
    `- ${en ? 'Organizers' : '主办方'}: ${rec.organizers.join(' × ')}`,
    ...(rec.partners.length ? [`- ${en ? 'Partner Communities' : '合作社区'}: ${rec.partners.join(', ')}`] : []),
    ...(rec.priceRange ? [`- ${en ? 'Admission' : '票价'}: ${rec.priceRange}`] : []),
    ...(rec.prizes ? [`- ${en ? 'Prize Pool' : '奖金池'}: ${rec.prizes.pool}${rec.prizes.totalPool ? ` (${rec.prizes.totalPool})` : ''}`] : []),
    `- ${en ? 'Landing Page' : '活动落地页'}: ${rec.urls.landing}`,
    ...(rec.urls.registration ? [`- ${en ? 'Registration URL' : '活动行报名直达'}: ${rec.urls.registration}`] : []),
    `- ${en ? 'Calendar (.ics)' : '日历文件 (.ics)'}: ${rec.urls.ics}`,
    `- ${en ? 'All Events JSON' : '全部活动 JSON'}: ${origin}${en ? '/en' : ''}/events.json`,
    '',
  ];

  const body = (entry.body ?? '').trim();
  if (body) {
    lines.push(body, '');
  }

  if (rec.agenda.length > 0) {
    lines.push(en ? '## Schedule' : '## 活动日程', '');
    for (const slot of rec.agenda) {
      lines.push(`- **${slot.time}** — **${slot.title}**: ${slot.description}`);
    }
    lines.push('');
  }

  if (rec.observers.length > 0) {
    lines.push(en ? '## Observers & Guests' : '## 观察员与嘉宾', '');
    for (const g of rec.observers) {
      lines.push(`- **${g.name}**${g.handle ? ` (${g.handle})` : ''} — ${g.role}: ${g.bio}`);
    }
    lines.push('');
  } else if (entry.data.guestsNote) {
    lines.push(en ? '## Observers & Guests' : '## 观察员与嘉宾', '', entry.data.guestsNote, '');
  }

  if (rec.prompts.length > 0) {
    lines.push(en ? '## Five Starting Prompts' : '## 五个选题灵感', '');
    for (const p of rec.prompts) {
      lines.push(`- **${p.num} ${p.title}**: ${p.body}`);
    }
    if (entry.data.relayNote) {
      lines.push(`- **${entry.data.relayNote.title}**: ${entry.data.relayNote.body}`);
    }
    lines.push('');
  }

  if (rec.prizes) {
    lines.push(en ? '## Prizes & Judging' : '## 奖项与奖金', '');
    lines.push(`- ${en ? 'City Pool' : '单站奖金'}: ${rec.prizes.pool}${rec.prizes.totalPool ? ` (${rec.prizes.totalPool})` : ''}`);
    for (const award of rec.prizes.items) {
      lines.push(`- **${award.name}** (${award.amount}): ${award.detail}`);
    }
    if (rec.prizes.note) lines.push('', rec.prizes.note);
    lines.push('');
  }

  if (rec.tickets.length > 0) {
    lines.push(en ? '## Tickets' : '## 票种说明', '');
    for (const tk of rec.tickets) {
      const rule = tk.reviewRequired ? (en ? 'Approval required' : '需审核') : en ? 'Instant confirmation' : '免审核';
      lines.push(`- **${tk.name}** (${tk.priceLabel} · ${rule}): ${tk.note}`);
    }
    lines.push('');
  }

  if (rec.faq.length > 0) {
    lines.push(en ? '## FAQ' : '## 常见问题', '');
    for (const item of rec.faq) {
      lines.push(`**Q: ${item.question}**`, item.answer, '');
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcsCalendar(
  entries: AnyEventEntry[],
  locale: FeedLocale,
  origin = 'https://www.tsalon.tech',
  calName?: string,
): string {
  const en = locale === 'en';
  const prefix = en ? '/en' : '';
  const dtStamp = toIcsUtc(new Date('2026-12-24T10:00:00Z'));
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//T Salon//Events Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName ?? (en ? 'T Salon Developer Events' : 'T Salon 开发者社区活动'))}`,
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  for (const entry of entries) {
    const rec = serializeAgentEvent(entry, locale, origin);
    const descParts = [
      rec.summary,
      rec.priceRange ? `${en ? 'Admission' : '票种'}: ${rec.priceRange}` : null,
      rec.prizes ? `${en ? 'Prizes' : '奖金'}: ${rec.prizes.pool}` : null,
      `${en ? 'Details' : '详情页'}: ${rec.urls.landing}`,
      rec.urls.registration ? `${en ? 'Register' : '报名直达'}: ${rec.urls.registration}` : null,
    ].filter(Boolean);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${entry.id}@tsalon.tech`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${toIcsUtc(entry.data.startDate)}`,
      `DTEND:${toIcsUtc(entry.data.endDate)}`,
      `SUMMARY:${escapeIcsText(rec.title)}`,
      `LOCATION:${escapeIcsText(rec.address || rec.venue || rec.city)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      `URL:${rec.urls.registration || `${origin}${prefix}/events/${entry.id}/`}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}
