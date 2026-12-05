/* ==========================================================================
 * JioSync — bundled demo Telegram chats
 * ---------------------------------------------------------------------------
 * Three real-feeling Singaporean group chats used to seed the app on boot and
 * to give judges a one-click "load a chat" path. They are deliberately messy:
 * mind-changes, hidden budgets, dietary hard lines, pace clashes, voice notes
 * and a flight screenshot.
 *
 * `SAMPLE_TRIPS` carries the structured messages (fast, deterministic seeding).
 * `SAMPLE_TELEGRAM_JSON_EXPORT` is the same Penang conversation serialised the
 * way Telegram Desktop writes `result.json`, so the import pipeline can be
 * exercised with a genuine Telegram export file.
 * ========================================================================== */

import type { ChatMessage, MessageMedia } from '../../shared/types.js';

/** One bundled demo group chat. */
export interface SampleTrip {
  /** Stable session id — also used as the on-disk filename. */
  id: string;
  /** Group title exactly as it appears in Telegram. */
  name: string;
  description: string;
  /** Supergroup id used by the live webhook demo. */
  telegramChatId: string;
  messages: ChatMessage[];
}

/* -------------------------------------------------------------------------- */
/* Small builders                                                             */
/* -------------------------------------------------------------------------- */

function msg(
  id: string,
  timestamp: string,
  sender: string,
  text: string,
  media?: MessageMedia,
): ChatMessage {
  const message: ChatMessage = { id, sender, timestamp, text };
  if (media) message.media = media;
  return message;
}

/** Voice note whose transcript arrived from the audio pipeline. */
function voice(
  id: string,
  timestamp: string,
  sender: string,
  transcript: string,
  duration: string,
  filename: string,
): ChatMessage {
  return msg(
    id,
    timestamp,
    sender,
    `🎙 Voice message (${duration})\nTranscript: ${transcript}`,
    {
      kind: 'audio',
      mimeType: 'audio/ogg',
      filename,
      transcript,
    },
  );
}

/** Screenshot (flight search, hotel price, itinerary) with a vision caption. */
function shot(
  id: string,
  timestamp: string,
  sender: string,
  caption: string,
  note: string,
  filename: string,
): ChatMessage {
  return msg(
    id,
    timestamp,
    sender,
    note,
    { kind: 'image', mimeType: 'image/jpeg', filename, caption },
  );
}

/* -------------------------------------------------------------------------- */
/* 1. SG Squad Long Weekend — Penang vs Bali vs JB                            */
/* -------------------------------------------------------------------------- */

const PENANG_VS_BALI: ChatMessage[] = [
  msg(
    'pen-001',
    '2026-04-16T09:12:00+08:00',
    'Rachel',
    'guys long weekend trip sia. I opened a thread so we stop arguing in 4 different groups. Window is Apr 16-27, 3 nights, we fly or bus out. Drop your dates first then destination.',
  ),
  msg(
    'pen-002',
    '2026-04-16T09:18:00+08:00',
    'Chloe',
    'I free whole window Apr 16-27, no plan one. Only condition: not too tiring ah',
  ),
  msg(
    'pen-003',
    '2026-04-16T09:31:00+08:00',
    'Marcus',
    'sorry guys I can\u2019t do Apr 17-19, work deployment week. My manager confirm I\u2019m on standby for the release. After that I free.',
  ),
  msg(
    'pen-004',
    '2026-04-16T09:44:00+08:00',
    'Farhan',
    'Apr 20-27 I can do, Apr 17-19 also can but I\u2019m in JB so travel is easy for me. Non-negotiable thing from me: HALAL food. Every meal. Cannot gamble with non-halal stalls, my mum will scold me.',
  ),
  msg(
    'pen-005',
    '2026-04-16T10:02:00+08:00',
    'Priya',
    'before destination, budget. My max is $550 sgd. Anything more I cannot join already, I\u2019m saving for HDB downpayment leh.',
  ),
  msg(
    'pen-006',
    '2026-04-16T10:15:00+08:00',
    'Wei Ming',
    'Penang one. Food paradise, 5 hrs bus, cheap. And I want PACKED itinerary, every waking hour filled, food crawl non-stop, 6 places a day minimum. Holiday is for maximising lah.',
  ),
  msg(
    'pen-007',
    '2026-04-16T10:21:00+08:00',
    'Chloe',
    'no way packed one. I want chill trip. Cafe hopping, one cafe a day,慢慢慢慢 la. Packed itinerary my legs will resign before dinner.',
  ),
  msg(
    'pen-008',
    '2026-04-16T11:03:00+08:00',
    'Rachel',
    'Bali? I saw AirAsia SIN\u2013DPS return $380 in April. 3N can go. But 3 nights Bali is quite rushed for traffic.',
  ),
  voice(
    'pen-009',
    '2026-04-16T11:09:00+08:00',
    'Chloe',
    'eh guys I don\u2019t mind Bali ah, as long as not so much walking. I like the idea stay one area, cafe, beach, spa, then go home. If wei ming want to run around 6 places a day, I will join the first two then I go find aircon and wait for everyone.',
    '0:38',
    'voice_0416_1109.ogg',
  ),
  msg(
    'pen-010',
    '2026-04-16T12:40:00+08:00',
    'Marcus',
    'eh boss just moved release, I can do Apr 17-20 now! Deployment shifted to next week. So ignore my earlier message, Apr 17-20 all free for me already.',
  ),
  shot(
    'pen-011',
    '2026-04-16T13:02:00+08:00',
    'Marcus',
    'AirAsia flight search results, Singapore (SIN) to Denpasar (DPS), Thursday 24 April 2026 departure, return Sunday 26 April 2026, $298 return total, 1 bag included. Second result shows Scoot at $341 return.',
    'found flights! SIN\u2013DPS 24 Apr out, 26 Apr back, $298 return. Cheap right?',
    'airasia_sin_dps_24apr.jpg',
  ),
  msg(
    'pen-012',
    '2026-04-16T13:20:00+08:00',
    'Farhan',
    'Bali halal also ok I think, plenty Muslim quarters around. Penang also lots of halal Indian and Melayu food, Gurney drive area got many.',
  ),
  msg(
    'pen-013',
    '2026-04-16T14:05:00+08:00',
    'Priya',
    'actually can stretch to $650 max. That is my HARD cap, not soft. And flights NOT included in that number, so ground + food + hotel only. 650 or I out sia.',
  ),
  msg(
    'pen-014',
    '2026-04-16T14:11:00+08:00',
    'Chloe',
    'priya 650 or 550? u confusing me one',
  ),
  msg(
    'pen-015',
    '2026-04-16T14:12:00+08:00',
    'Priya',
    '650 lah, I already bumped it up. 550 was my old number, forget it.',
  ),
  msg(
    'pen-016',
    '2026-04-16T15:30:00+08:00',
    'Rachel',
    '650 without flights means Bali $298 flight + 3 nights hotel already blow the budget right. Penang bus $60 one way only.',
  ),
  msg(
    'pen-017',
    '2026-04-16T15:48:00+08:00',
    'Wei Ming',
    'JB is cheapest but 3 nights in JB is boring for me, I stay there already, my mother food too good I will gain weight. Also we can do Penang from JB.',
  ),
  msg(
    'pen-018',
    '2026-04-16T16:02:00+08:00',
    'Chloe',
    'also note I have shellfish allergy. Serious one, cannot one plate share with prawn. Not a preference, actual allergy.',
  ),
  msg(
    'pen-019',
    '2026-04-16T16:05:00+08:00',
    'Wei Ming',
    'ok ok no seafood for chloe then. But seafood is the WHOLE Penang thing liao lol',
  ),
  msg(
    'pen-020',
    '2026-04-16T16:20:00+08:00',
    'Rachel',
    'I\u2019m vegetarian, not strict, egg and dairy ok. Just no meat in my bowl please.',
  ),
  msg(
    'pen-021',
    '2026-04-16T18:44:00+08:00',
    'Farhan',
    'so dates first. Everyone can do Apr 24-26? Friday to Sunday, 2 nights work + 1 night Saturday... 3 nights if we take off Monday.',
  ),
  msg(
    'pen-022',
    '2026-04-16T18:52:00+08:00',
    'Marcus',
    'Apr 24-26 works for me now, confirmed.',
  ),
  msg(
    'pen-023',
    '2026-04-16T19:01:00+08:00',
    'Farhan',
    '24-26 ok for me.',
  ),
  msg(
    'pen-024',
    '2026-04-16T19:15:00+08:00',
    'Chloe',
    '24-26 can. But if Bali one I don\u2019t want to fly Friday morning 6am, my body cannot.',
  ),
  msg(
    'pen-025',
    '2026-04-16T19:40:00+08:00',
    'Priya',
    '24-26 ok for me. But if total more than 650 including my share of hotel and food, I out. Flight I can buy myself lah.',
  ),
  msg(
    'pen-026',
    '2026-04-16T20:05:00+08:00',
    'Wei Ming',
    '24-26 fine. But Bali or Penang or what? Cannot keep open.',
  ),
  msg(
    'pen-027',
    '2026-04-16T20:30:00+08:00',
    'Rachel',
    'leaning Penang, budget + halal + Farhan can drive. Bali nice but 3N is too short for Bali traffic, half the time in car.',
  ),
  msg(
    'pen-028',
    '2026-04-17T08:15:00+08:00',
    'Wei Ming',
    'Bali if flight under 350 and we use private driver, not Grab. Penang I support also but the food crawl idea is better in Penang.',
  ),
  msg(
    'pen-029',
    '2026-04-17T08:22:00+08:00',
    'Farhan',
    'Penang +1 for me. Halal certified everywhere, and cheaper. But if Bali, need halal-friendly hotel with prayer mat, cannot like that.',
  ),
  msg(
    'pen-030',
    '2026-04-17T08:40:00+08:00',
    'Chloe',
    'I honestly don\u2019t mind either. Just need chill + no shellfish + not more than 650. Penang bus is more relaxing for me, no check-in drama.',
  ),
  msg(
    'pen-031',
    '2026-04-17T09:02:00+08:00',
    'Marcus',
    'Priya is the one setting the price ceiling right. 650 hard cap. So Bali 298 flight + hotel + food = what number?',
  ),
  msg(
    'pen-032',
    '2026-04-17T09:20:00+08:00',
    'Priya',
    'Bali $650 all in with flights is not possible lah. Penang can do comfortably under 400 with bus + 2 nights hotel.',
  ),
  msg(
    'pen-033',
    '2026-04-17T09:45:00+08:00',
    'Rachel',
    'then Penang? 24-26 Apr, 2 nights hotel George Town, halal food map, cafe for chloe, food crawl for wei ming. Wei ming can do half day packed and half day chill? split the group?',
  ),
  msg(
    'pen-034',
    '2026-04-17T10:02:00+08:00',
    'Wei Ming',
    'hmm can lah if morning is packed and afternoon we chill. But I want at least 5 food places a day.',
  ),
  voice(
    'pen-035',
    '2026-04-17T10:10:00+08:00',
    'Farhan',
    'ok from my side, if it is Penang 24 to 26 April, I can bring my car from JB and drive everyone, so we save the bus ticket and can go eat around freely. Halal food I will map out before. If Bali also I can go but then we need to fix the flight price first, otherwise the budget for some people cannot make it.',
    '0:52',
    'voice_0417_1010.ogg',
  ),
  msg(
    'pen-036',
    '2026-04-17T10:25:00+08:00',
    'Marcus',
    'who\u2019s booking hotel? I can do it if everyone transfer me the money by Friday.',
  ),
  msg(
    'pen-037',
    '2026-04-17T10:41:00+08:00',
    'Rachel',
    'I can book. But nobody have decided destination yet so still open question.',
  ),
  msg(
    'pen-038',
    '2026-04-17T11:00:00+08:00',
    'Chloe',
    'one more thing, if we go Penang, can we NOT do 6am bus? 5 hours in the bus at 6am then we all zombie.',
  ),
  msg(
    'pen-039',
    '2026-04-17T11:20:00+08:00',
    'Wei Ming',
    'then we take the 9am bus and eat dinner in Penang. Or Farhan drive. Farhan drive is best.',
  ),
  msg(
    'pen-040',
    '2026-04-17T12:05:00+08:00',
    'Farhan',
    'I drive. So transport basically solved, my share very low. Which means budget cap for others can stay 650 right.',
  ),
  msg(
    'pen-041',
    '2026-04-17T12:30:00+08:00',
    'Priya',
    'yes 650 hard cap. Do not test me.',
  ),
  msg(
    'pen-042',
    '2026-04-20T09:12:00+08:00',
    'Marcus',
    'final check, everyone ok with 24-26 April and Penang? I don\u2019t want another 3 days of this 😅',
  ),
  msg(
    'pen-043',
    '2026-04-20T09:30:00+08:00',
    'Farhan',
    'ok from me.',
  ),
  msg(
    'pen-044',
    '2026-04-20T09:44:00+08:00',
    'Chloe',
    'ok from me, as long as chill.',
  ),
  msg(
    'pen-045',
    '2026-04-20T10:01:00+08:00',
    'Wei Ming',
    'Penang ok. But I want the food crawl confirmed 5 places a day, don\u2019t promise then sleep whole morning.',
  ),
];

/* -------------------------------------------------------------------------- */
/* 2. Tokyo Autumn 5D4N Squad                                                 */
/* -------------------------------------------------------------------------- */

const TOKYO_AUTUMN: ChatMessage[] = [
  msg(
    'tok-001',
    '2026-10-02T21:14:00+08:00',
    'Shi Ying',
    'ok Tokyo 5D4N serious planning start now. My take off window is Oct 15-26, so anything inside that. 4 nights, we land Thursday fly back Monday.',
  ),
  msg(
    'tok-002',
    '2026-10-02T21:22:00+08:00',
    'Danial',
    'Oct 16-20 I can do. Oct 21-23 I cannot do, overseas client workshop, confirmed by my boss already. So please don\u2019t pick that week.',
  ),
  msg(
    'tok-003',
    '2026-10-02T21:31:00+08:00',
    'Bee Hua',
    'Oct 15-26 all free for me. Just tell me early, I need to lock my annual leave.',
  ),
  msg(
    'tok-004',
    '2026-10-02T21:40:00+08:00',
    'Ken',
    'budget. My max is 1800 SGD, hard cap. Flights included in that number. I already saw Oct tickets around 780 so that leaves 1000 for 4 nights.',
  ),
  msg(
    'tok-005',
    '2026-10-02T21:48:00+08:00',
    'Firdaus',
    'I\u2019m good with 1800 too but I\u2019d say around 1500 is more comfortable for me, ideally less. Soft cap for me.',
  ),
  msg(
    'tok-006',
    '2026-10-02T22:02:00+08:00',
    'Danial',
    'dietary from me: I\u2019m vegan, no honey no dairy no egg. Not picky about style but vegan is non-negotiable. Tokyo actually got decent vegan ramen now.',
  ),
  msg(
    'tok-007',
    '2026-10-02T22:07:00+08:00',
    'Bee Hua',
    'me too: NO SHELLFISH. Prawn, crab, scallop all cannot, I get sick for a whole day. Not a preference, allergy. Fish is fine, chicken fine.',
  ),
  msg(
    'tok-008',
    '2026-10-02T22:15:00+08:00',
    'Shi Ying',
    'so itinerary style? I\u2019m chill-ish, one or two areas a day max. Last time Osaka we walked 22km and I could not talk for two days.',
  ),
  msg(
    'tok-009',
    '2026-10-02T22:24:00+08:00',
    'Firdaus',
    'I want packed honestly. TeamLab, teamLab, then more teamLab. 4 places a day min, non-stop.',
  ),
  msg(
    'tok-010',
    '2026-10-03T08:30:00+08:00',
    'Ken',
    'Kyoto vs Osaka base? My original idea is Osaka for the whole trip because flights to KIX cheaper and food is better. But now I\u2019m thinking Kyoto 2 nights then Osaka 2 nights is better for autumn leaves.',
  ),
  msg(
    'tok-011',
    '2026-10-03T08:52:00+08:00',
    'Shi Ying',
    'agree with Ken, Kyoto first. Autumn leaves in Kyoto in October is the whole point. Osaka only as the last 2 nights food night.',
  ),
  msg(
    'tok-012',
    '2026-10-03T09:10:00+08:00',
    'Danial',
    'then Kyoto is fine for me. Need vegan options near hotel, Tokyo and Kyoto both ok.',
  ),
  msg(
    'tok-013',
    '2026-10-03T09:25:00+08:00',
    'Firdaus',
    'wait so we NOT doing Osaka day trip from Tokyo? I really want Dotonbori one night at least.',
  ),
  msg(
    'tok-014',
    '2026-10-03T09:40:00+08:00',
    'Ken',
    'we are doing Osaka, just not as a day trip. Changed my mind — we stay 2 nights Osaka at the end, so no 3 hour train round trip wasting a day.',
  ),
  msg(
    'tok-015',
    '2026-10-03T10:02:00+08:00',
    'Bee Hua',
    'that works for me. But 1800 with flights included is quite tight for 4 nights Kyoto + Osaka. Hotel there is expensive in October.',
  ),
  shot(
    'tok-016',
    '2026-10-03T10:31:00+08:00',
    'Ken',
    'Skyscanner search: Singapore to Tokyo Narita, Thursday 15 October 2026 return, Monday 19 October 2026, SGD 762 return on Scoot with 20kg baggage. Alternative Singapore to Osaka KIX return, SGD 811.',
    'found the flights. 762 return SIN-NRT 15-19 Oct. But we want 4 nights so maybe 15-19 or 16-20.',
    'skyscanner_sin_nrt_oct.jpg',
  ),
  msg(
    'tok-017',
    '2026-10-03T11:00:00+08:00',
    'Danial',
    '16-20 Oct then, Thursday to Monday. That avoids my workshop.',
  ),
  msg(
    'tok-018',
    '2026-10-03T11:12:00+08:00',
    'Bee Hua',
    '16-20 ok for me.',
  ),
  msg(
    'tok-019',
    '2026-10-03T11:30:00+08:00',
    'Shi Ying',
    '16-20 ok. 4 nights, 5 days. Kyoto 2 nights, Osaka 2 nights.',
  ),
  msg(
    'tok-020',
    '2026-10-03T12:00:00+08:00',
    'Firdaus',
    '16-20 also ok for me. But then only 1 day for Tokyo? Too short liao.',
  ),
  msg(
    'tok-021',
    '2026-10-04T09:00:00+08:00',
    'Ken',
    'so total per person: flight 762 + 4 nights hotel split 2 pax = 620 + food 300 + transport 150 = about 1830. That is over my 1800 hard cap slightly.',
  ),
  msg(
    'tok-022',
    '2026-10-04T09:20:00+08:00',
    'Firdaus',
    'then we drop one paid attraction? TeamLab is 3800 yen each, that is like 35 SGD.',
  ),
  msg(
    'tok-023',
    '2026-10-04T09:41:00+08:00',
    'Shi Ying',
    'or we take hostel capsule instead of hotel, cheaper and cleaner. My chill pace also means fewer paid things.',
  ),
  msg(
    'tok-024',
    '2026-10-04T10:15:00+08:00',
    'Danial',
    'capsule is fine for me, vegan food is the hard part not the bed.',
  ),
  msg(
    'tok-025',
    '2026-10-05T19:20:00+08:00',
    'Bee Hua',
    'guys I have to say, if we cannot keep it under 1800 for Ken, we need to cut something. And we cannot cut the Kyoto autumn stuff, that\u2019s the reason I want to go.',
  ),
  msg(
    'tok-026',
    '2026-10-05T19:44:00+08:00',
    'Ken',
    'I can stretch to 1900 if flights drop, but 1800 is my hard cap right now. Do not plan for 2000 please.',
  ),
];

/* -------------------------------------------------------------------------- */
/* 3. Bintan vs Batam Chill Retreat                                          */
/* -------------------------------------------------------------------------- */

const BINTAN_CHILL: ChatMessage[] = [
  msg(
    'bin-001',
    '2026-04-06T20:05:00+08:00',
    'Jia Xin',
    'quick one, 2 nights ferry trip, Bintan or Batam. Nobody wants a flight this time, just want beach + massage + eat. Weekend of Apr 24-26 is my preference.',
  ),
  msg(
    'bin-002',
    '2026-04-06T20:12:00+08:00',
    'Sheng',
    'Apr 24-26 free for me. Batam is cheaper, Bintan is nicer beach IMO.',
  ),
  msg(
    'bin-003',
    '2026-04-06T20:19:00+08:00',
    'Nuha',
    'sorry I cannot do Apr 10-12 one, that weekend I got my sister\u2019s wedding dinner in Serangoon. Apr 24-26 I can do though.',
  ),
  msg(
    'bin-004',
    '2026-04-06T20:26:00+08:00',
    'Aizad',
    'Apr 24-26 ok for me. I\u2019m halal, so halal food only, but Batam and Bintan both got plenty so no problem.',
  ),
  msg(
    'bin-005',
    '2026-04-06T20:40:00+08:00',
    'Jia Xin',
    'so Apr 10-12 is off the table, and we all can do Apr 24-26. Then it\u2019s just Bintan or Batam.',
  ),
  msg(
    'bin-006',
    '2026-04-07T09:15:00+08:00',
    'Nuha',
    'yes 24-26 I confirm can already. My wedding thing is a different weekend.',
  ),
  msg(
    'bin-007',
    '2026-04-07T09:30:00+08:00',
    'Sheng',
    'then Bintan. Resorts World is chill, ferry 1 hr from Harbourfront, no immigration drama.',
  ),
  msg(
    'bin-008',
    '2026-04-07T09:45:00+08:00',
    'Jia Xin',
    'Bintan +1. My budget max is $600 sgd, soft cap, I would rather keep it around 450. Ferry plus hotel plus food should fit.',
  ),
  msg(
    'bin-009',
    '2026-04-07T10:00:00+08:00',
    'Aizad',
    'same, around 500 for me. No flights needed so we are all fine.',
  ),
  msg(
    'bin-010',
    '2026-04-07T10:20:00+08:00',
    'Sheng',
    'my side also no issue, 500 enough. I\u2019m chill pace, one beach day one massage day.',
  ),
  msg(
    'bin-011',
    '2026-04-07T10:35:00+08:00',
    'Nuha',
    'same, chill. Just no seafood buffet for me, I\u2019m not keen but not allergy, so soft preference only.',
  ),
  msg(
    'bin-012',
    '2026-04-08T12:00:00+08:00',
    'Jia Xin',
    'so Bintan 24-26 Apr, 2 nights, 4 pax, ferry Friday morning, back Sunday evening. Book or not?',
  ),
  msg(
    'bin-013',
    '2026-04-08T12:15:00+08:00',
    'Aizad',
    'book it.',
  ),
  msg(
    'bin-014',
    '2026-04-08T12:31:00+08:00',
    'Sheng',
    'book.',
  ),
  msg(
    'bin-015',
    '2026-04-08T13:02:00+08:00',
    'Nuha',
    'book from me also.',
  ),
];

/* -------------------------------------------------------------------------- */
/* Exports                                                                    */
/* -------------------------------------------------------------------------- */

/** The three bundled demo chats, ready to seed into storage on boot. */
export const SAMPLE_TRIPS: SampleTrip[] = [
  {
    id: 'penang-bali-chaos',
    name: 'SG Squad Long Weekend (Telegram)',
    description:
      'Six friends, 3 nights, Apr 16\u201327: Penang vs Bali vs JB. Halal hard line, $650 hard budget cap (raised from $550), a work-deployment block that got lifted, shellfish allergy, chill vs packed pace clash, plus a flight screenshot and two voice notes.',
    telegramChatId: '-1001700000001',
    messages: PENANG_VS_BALI,
  },
  {
    id: 'tokyo-autumn-squad',
    name: 'Tokyo Autumn 5D4N Squad',
    description:
      'Five friends, Oct 15\u201326 window, 4 nights Kyoto + Osaka. Vegan and no-shellfish dietary rules, $1,800 SGD hard cap including flights, one workshop block, and a Kyoto-vs-Osaka-base mind change.',
    telegramChatId: '-1001700000002',
    messages: TOKYO_AUTUMN,
  },
  {
    id: 'bintan-batam-chill',
    name: 'Bintan vs Batam Chill Retreat',
    description:
      'Four friends, quick 2-night ferry weekend. One date conflict (a wedding dinner) blocks a candidate weekend; once it is clarified the group lands above 90% consensus instantly.',
    telegramChatId: '-1001700000003',
    messages: BINTAN_CHILL,
  },
];

/* -------------------------------------------------------------------------- */
/* Telegram Desktop result.json export                                        */
/* -------------------------------------------------------------------------- */

/** Group title used in the sample export. */
const PENANG_VS_BALI_NAME = 'SG Squad Long Weekend (Telegram)';

/** Deterministic pseudo-id so the export is stable across restarts. */
function numericId(seed: string): number {
  let hash = 7;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 1_000_000;
  return hash;
}

interface TelegramExportMessage {
  id: number;
  type: 'message';
  date: number;
  date_unixtime: string;
  actor: string;
  actor_id: string;
  from: string;
  from_id: string;
  text: string;
}

/** Serialise a chat into the shape Telegram Desktop writes to result.json. */
function toTelegramJsonExport(
  name: string,
  chatId: string,
  messages: ChatMessage[],
): string {
  const exported: TelegramExportMessage[] = messages.map((message, index) => {
    const epoch = Math.floor(Date.parse(message.timestamp) / 1000);
    const actor = `user${numericId(message.sender)}`;
    const row: TelegramExportMessage = {
      id: index + 1,
      type: 'message',
      date: Number.isNaN(epoch) ? 1776300000 + index : epoch,
      date_unixtime: new Date(Number.isNaN(epoch) ? 1776300000000 : epoch * 1000)
        .toISOString()
        .replace('T', ' ')
        .replace(/\.\d{3}Z$/, ''),
      actor,
      actor_id: actor,
      from: message.sender,
      from_id: actor,
      text: message.text,
    };
    return row;
  });

  return JSON.stringify(
    {
      name,
      type: 'private_group',
      id: numericId(chatId),
      messages: exported,
    },
    null,
    2,
  );
}

/**
 * A genuine Telegram Desktop `result.json` for the Penang chat. Download it
 * from `/api/telegram/sample-export` and upload it straight into the importer.
 */
export const SAMPLE_TELEGRAM_JSON_EXPORT: string = toTelegramJsonExport(
  PENANG_VS_BALI_NAME,
  '-1001700000001',
  PENANG_VS_BALI,
);

/** Every sample trip rendered as a plain-text Telegram-style paste. */
export function sampleTripToPaste(trip: SampleTrip): string {
  return trip.messages
    .map((message) => {
      const stamp = message.timestamp.replace('T', ' ').slice(0, 16);
      return `[${stamp}] ${message.sender}: ${message.text}`;
    })
    .join('\n');
}