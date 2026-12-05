import type { RecipeCard } from '../../shared/types';

/** Compact editorial keyframe: warm parchment frame, terracotta/jade emblem, numbered seal. */
function makeHeirloomSvg(stepNum: number, sceneTitle: string, caption: string, accentHex: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300">
<rect width="480" height="300" fill="#f6ecd9"/>
<rect x="10" y="10" width="460" height="280" fill="none" stroke="#b3502e" stroke-width="3"/>
<rect x="18" y="18" width="444" height="264" fill="none" stroke="#3e7d6b" stroke-width="1"/>
<g stroke="${accentHex}" stroke-width="2.5" fill="none" stroke-linecap="round">
<circle cx="240" cy="118" r="52"/>
<path d="M196 118 q44 -34 88 0 q-44 34 -88 0"/>
<line x1="240" y1="52" x2="240" y2="66"/><line x1="240" y1="170" x2="240" y2="184"/>
</g>
<circle cx="308" cy="70" r="24" fill="#b3502e"/>
<text x="308" y="79" font-family="Georgia,serif" font-size="24" fill="#f6ecd9" text-anchor="middle" font-weight="bold">${stepNum}</text>
<text x="240" y="222" font-family="Georgia,serif" font-size="21" fill="#5a3222" text-anchor="middle">${esc(sceneTitle)}</text>
<text x="240" y="248" font-family="Georgia,serif" font-size="14" fill="#3e7d6b" text-anchor="middle">${esc(caption)}</text>
<line x1="150" y1="262" x2="330" y2="262" stroke="#b3502e" stroke-width="1.5"/>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

const T = (n: number, s: string, c: string) => makeHeirloomSvg(n, s, c, '#b3502e');
const J = (n: number, s: string, c: string) => makeHeirloomSvg(n, s, c, '#3e7d6b');

export const SAMPLE_RECIPES: RecipeCard[] = [  /* ---------------- 1. Ah Ma's Crispy Chai Poh Omelette (菜脯蛋) ---------------- */
  {
    id: 'sample-chai-poh-omelette',
    title: "Ah Ma's Crispy Chai Poh Omelette (菜脯蛋)",
    subtitle: 'The breakfast omelette with a lace-crisp skirt — 3 eggs, salty-sweet dried radish, zero guesswork.',
    cookName: 'Ah Ma (Grandma Mei Ling, 78)',
    heritageTag: 'Teochew-Singaporean Home Kitchen',
    familyStory:
      'Ah Ma has made this 菜脯蛋 every morning for 52 years — first for her husband in the Kampong Bahru flat, now for her grandchildren. She swears the secret is "agak-agak the oil, but listen to the sizzle".',
    detectedLanguages: ['Teochew', 'Singlish', 'Mandarin'],
    servings: 3,
    prepTimeMin: 8,
    cookTimeMin: 6,
    difficulty: 'Everyday',
    calibrationSummary:
      'Analysed a 96-second phone clip of Ah Ma cooking. Converted 6 vague spoken amounts (chai poh "one handful", oil "a little bit", pepper "one whack", etc.) to grams/tbsp via frame-diff volume estimates and wok-full comparisons.',
    agakMomentsCalibrated: 6,
    secretTips: [
      'Soak the chai poh in water for 5 minutes if it tastes too salty — Teochew radish varies by batch, then squeeze dry hard.',
      'The oil is only "a little" if the wok is already hot; cold oil kills the lace skirt. Drop the egg and it should hiss instantly.',
      'Crack the eggs into a bowl with the chai poh first — never scatter radish into the pan, Ah Ma says it cooks unevenly.',
      'Flip with the plate, not the wok. Slide the omelette onto a plate, cover with wok, flip back, tuck the edges in.',
    ],
    ingredients: [
      {
        id: 'cp-ing-1',
        name: 'Eggs, beaten',
        originalPhrase: 'three eggs okay, not too big one',
        originalLanguage: 'Singlish',
        calibratedAmount: '3 large eggs (≈150 g)',
        numericAmount: 3,
        unit: 'eggs',
        visualEvidence: 'Three size-L eggs clearly shown in sequence on the bench before being cracked; shell count matches audio.',
        timestampSec: 4,
        confidence: 'high',
        mismatchAlert: null,
      },
      {
        id: 'cp-ing-2',
        name: 'Chai poh (菜脯, dried salted radish)',
        originalPhrase: 'one handful chai poh, taste one bite already know',
        originalLanguage: 'Teochew-English',
        calibratedAmount: '60 g, finely diced',
        numericAmount: 60,
        unit: 'g',
        visualEvidence: 'Handful frame-diffed against a 60 g reference pile; Ah Ma pre-dices on a small board so volume estimate is reliable.',
        timestampSec: 9,
        confidence: 'high',
        mismatchAlert: null,
      },
      {
        id: 'cp-ing-3',
        name: 'Cooking oil',
        originalPhrase: 'just a little bit of oil lah',
        originalLanguage: 'Singlish',
        calibratedAmount: '2.5 tbsp (38 ml)',
        numericAmount: 2.5,
        unit: 'tbsp',
        visualEvidence: 'Bottle tilt held ≈2.5 s at 15 ml/s frame rate ≈ 38 ml pooled across wok base — far more than "a little bit" implies.',
        timestampSec: 18,
        confidence: 'medium',
        mismatchAlert:
          'Spoken "a little bit of oil" vs measured ~2.5 tbsp (38 ml). The generous oil is intentional — it fries the omelette skirt into golden lace. Keep 38 ml; do not reduce.',
      },
      {
        id: 'cp-ing-4',
        name: 'White pepper, ground',
        originalPhrase: 'one whack pepper',
        originalLanguage: 'Singlish',
        calibratedAmount: '¼ tsp (≈0.5 g)',
        numericAmount: 0.25,
        unit: 'tsp',
        visualEvidence: 'Single shake of a shaker held ≈0.5 s; dusting covers the beaten eggs thinly, consistent with a quarter teaspoon.',
        timestampSec: 24,
        confidence: 'medium',
        mismatchAlert: null,
      },
      {
        id: 'cp-ing-5',
        name: 'Fine sugar',
        originalPhrase: 'sikit sugar to cut the salty',
        originalLanguage: 'Singlish-Teochew',
        calibratedAmount: '½ tsp (2 g)',
        numericAmount: 0.5,
        unit: 'tsp',
        visualEvidence: 'Two-finger pinch estimated against salt-sugar spoon comparison frame; balances the chai poh saltiness.',
        timestampSec: 27,
        confidence: 'medium',
        mismatchAlert: null,
      },
      {
        id: 'cp-ing-6',
        name: 'Spring onion, sliced',
        originalPhrase: 'the green part only, enough lah',
        originalLanguage: 'Singlish',
        calibratedAmount: '2 spring onions, 1 cm slices (20 g)',
        numericAmount: 20,
        unit: 'g',
        visualEvidence: 'Two onions on board, greens only carried to the wok; leftover whites set aside visibly at 31 s.',
        timestampSec: 31,
        confidence: 'high',
        mismatchAlert: null,
      },
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Rehydrate & dice the chai poh',
        startSec: 0,
        keyframeSec: 9,
        endSec: 20,
        originalQuote: '菜脯要先浸一下水，不然太咸。切到细细粒，一粒一粒这样。',
        phoneticQuote: 'cai poh yao xian jin yixia shui, bu ran tai xian. Qie dao xixi li.',
        englishTranslation: 'Soak the dried radish first, otherwise too salty. Dice it very fine, grain by grain like this.',
        calibratedInstruction:
          'Rinse 60 g chai poh, soak in 100 ml warm water 5 minutes, drain and squeeze dry, then dice to ≤3 mm pieces.',
        heatLevel: 'off',
        durationSec: 20,
        sensoryCues: {
          visual: 'Pale amber radish cubes loosening in cloudy soak water, then glistening when squeezed dry.',
          audio: 'Soft squelch of the squeeze-bowl; knife ticking a fast even rhythm on the board.',
          aromaOrTexture: 'Salty-sweet fermented radish aroma; dice should feel moist but not wet.',
        },
        calibrationReasoning:
          'Soak time read from continuous submersion frames (0–9 s) plus drain shot; Ah Ma says "浸一下" but frames show a full 5-minute soak off-camera before recording.',
        keyframeUrl: T(1, 'Soak & Dice the Chai Poh', 'Step 1 · Prep the dried radish'),
      },
      {
        stepNumber: 2,
        title: 'Beat eggs with chai poh & pepper',
        startSec: 20,
        keyframeSec: 27,
        endSec: 40,
        originalQuote: '蛋三粒，打散，菜脯倒进去，加一记胡椒、一点糖就好。',
        phoneticQuote: 'Dan san li, da san, cai poh dao jinqu, jia yi ji hujiao, yidian tang jiu hao.',
        englishTranslation: 'Three eggs, beat them, pour the radish in, one whack of pepper, a bit of sugar and that is all.',
        calibratedInstruction:
          'Beat 3 eggs with ¼ tsp white pepper and ½ tsp sugar until uniform yellow with no streaks, then fold in the diced chai poh and spring onion greens.',
        heatLevel: 'off',
        durationSec: 20,
        sensoryCues: {
          visual: 'Chopstick strokes lifting a pale vortex; radish cubes suspended evenly through the yellow.',
          audio: 'Hollow tapping of chopsticks against bowl rim, quick silverbeat pattern.',
          aromaOrTexture: 'Raw eggy smell sharpened by peppery bite; mixture should look homogenous, not marbled.',
        },
        calibrationReasoning:
          'Beat duration calibrated from chopstick-motion frame rate (~2 strokes/sec for ~35 s → trimmed to the 20 s shown); sugar and pepper timestamps read at 24 s and 27 s.',
        keyframeUrl: J(2, 'Beat, Season & Fold', 'Step 2 · Build the egg mixture'),
      },
      {
        stepNumber: 3,
        title: 'Heat the oil until it ripples',
        startSec: 40,
        keyframeSec: 48,
        endSec: 58,
        originalQuote: '轮一点油就够了啦——镬要烧到滚滚下，先试一块菜脯。',
        phoneticQuote: 'Lun xidi you jiu gou le la — guo yao shao dao gun gun xia, xian shi yikuai cai poh.',
        englishTranslation: 'Just a little oil is enough — the wok must be screaming hot; test a piece of radish first.',
        calibratedInstruction:
          'Pour 38 ml oil into a carbon-steel wok over high heat for ~45 s until it shimmers and ripples in waves; test with one radish cube — it should sizzle and float within 3 s.',
        heatLevel: 'high',
        durationSec: 18,
        sensoryCues: {
          visual: 'Oil sheeting down wok walls then pooling in liquid-mercury ripples; test cube fizzing at once.',
          audio: 'Low rising roar of oil approaching smoking point, test cube crackling immediately.',
          aromaOrTexture: 'Faint nutty oil aroma just before smoke; no raw-oil smell allowed.',
        },
        calibrationReasoning:
          'Flame collar stays full-blue from 41 s; ripple pattern first visible at 46 s, confirming ~45 s preheat for a 26 cm wok at high BTU.',
        keyframeUrl: T(3, 'Scream-Hot Wok, Ripples of Oil', 'Step 3 · High heat preheat'),
      },
      {
        stepNumber: 4,
        title: 'Pour in the egg — hear the lace',
        startSec: 58,
        keyframeSec: 66,
        endSec: 78,
        originalQuote: '倒下去要"兹"一声！这个声音对，就脆。镬气就是这样来的。',
        phoneticQuote: 'Dao xiaqu yao "zi" yi sheng! Zhege shengyin dui, jiu cui. Wo hei jiushi zheyang laid e.',
        englishTranslation: 'Pour it in and it must go "TSZ"! When that sound is right, it is crispy. That is where wok hei comes from.',
        calibratedInstruction:
          'From 30 cm height, pour the egg mixture in one motion into the centre; let it bubble 8–10 s undisturbed until the edges puff into golden lace before nudging the centre.',
        heatLevel: 'high',
        durationSec: 20,
        sensoryCues: {
          visual: 'Mixture ballooning at the rim, blisters catching amber; centre still glossy-wet at 10 s.',
          audio: 'The signature aggressive "tsz" hiss, then crackling bubble pops at the lacy edge.',
          aromaOrTexture: 'Toasted egg and wok-smoke aroma; edges should be rigid lace, centre jiggly.',
        },
        calibrationReasoning:
          'Pour captured frame-by-frame at 58–61 s; edge-set time measured from first bubble-free rim frame (66 s) to full lace ring (76 s) ≈ 10 s at high flame.',
        keyframeUrl: J(4, 'The Lace Skirt Forms', 'Step 4 · Listen for the "tsz"'),
      },
      {
        stepNumber: 5,
        title: 'Plate-flip & tuck',
        startSec: 78,
        keyframeSec: 88,
        endSec: 96,
        originalQuote: '盖一盖，翻过来，最后三十秒就够了。好，起锅，趁热吃！',
        phoneticQuote: 'Gai yi gai, fan guolai, zuihou sanshi miao jiu gou le. Hao, qi guo, chen re chi!',
        englishTranslation: 'Cover it, flip it over, thirty seconds at the end is enough. Okay, out of the wok — eat it piping hot!',
        calibratedInstruction:
          'Flip via plate: slide omelette onto a plate, invert back into wok, press edges, finish 25–30 s until second side is freckled gold; serve immediately with extra pepper.',
        heatLevel: 'medium-high',
        durationSec: 18,
        sensoryCues: {
          visual: 'Second side emerging deep gold with charred lacings; steam escaping in a plume as it leaves the wok.',
          audio: 'Wet slap of the plate flip, then a final crisp sputter as fat re-fries the base.',
          aromaOrTexture: 'Caramelised egg and radish, unmistakable wok hei; shatter-crisp rim, custardy middle.',
        },
        calibrationReasoning:
          'Flip executed 79–81 s; colour-matched second side against Ah Ma\'s finished reference frame at 96 s, giving ~28 s finish time at medium-high.',
        keyframeUrl: T(5, 'Flip, Tuck & Serve Piping Hot', 'Step 5 · The plate flip'),
      },
    ],
    dialectGlossary: [
      {
        term: 'agak-agak',
        language: 'Malay / Singlish',
        literalMeaning: 'estimate / by feel',
        cookingMeaning: 'Cooking by instinct with no measurement — here converted to calibrated grams and tbsp.',
      },
      {
        term: 'chai poh (菜脯)',
        language: 'Teochew',
        literalMeaning: 'dry radish (菜 = vegetable, 脯 = dried/preserved)',
        cookingMeaning: 'Sun-dried salted preserved radish; the salty-sweet soul of Teochew omelettes and congee.',
      },
      {
        term: 'bao xiang (爆香)',
        language: 'Mandarin (Cantonese-origin technique)',
        literalMeaning: 'burst-fragrant',
        cookingMeaning: 'Flash-frying aromatics in screaming-hot oil to release volatile aroma — the base note of wok hei.',
      },
      {
        term: 'sikit',
        language: 'Malay / Singlish',
        literalMeaning: 'a little',
        cookingMeaning: 'A vague "a little" — calibrated here to ½ tsp sugar to balance the chai poh.',
      },
      {
        term: 'wok hei (镬气)',
        language: 'Cantonese via Singaporean hawker usage',
        literalMeaning: "breath of the wok",
        cookingMeaning: 'The smoky charred aroma from high-heat carbon-steel cooking; achieved here by preheating oil until it ripples.',
      },
    ],
    modelUsed: 'gemini-4-hydrogen',
    createdAt: new Date('2026-02-14T09:00:00Z').toISOString(),
    isSample: true,
  },

  /* ---------------- 2. Ah Gong's Braised Tau Eu Bak (豆油肉) ---------------- */
  {
    id: 'sample-tau-eu-bak',
    title: "Ah Gong's Braised Tau Eu Bak (豆油肉)",
    subtitle: 'The Hokkien soy-braised pork belly — 70 years of CNY Sundays, reduced to a mahogany glaze.',
    cookName: 'Ah Gong (Grandpa Boon Hock, 81)',
    heritageTag: 'Hokkien-Peranakan Family Heirloom',
    familyStory:
      'Ah Gong braises tau eu bak every Chinese New Year from the same earthenware pot his mother carried from Zhangzhou. He claims the pot "remembers the sauce" — we just measure what he pours.',
    detectedLanguages: ['Hokkien', 'Singlish', 'Malay'],
    servings: 5,
    prepTimeMin: 15,
    cookTimeMin: 55,
    difficulty: 'Weekend Classic',
    calibrationSummary:
      'Analysed a 55-minute braise recorded in 5 timed segments. Calibrated 7 ingredients against frame-diff volumes and the earthenware pot fill-line, converting 7 vague pours ("one splash", "the sweet kind", "until the smell change") into exact measures and heat states.',
    agakMomentsCalibrated: 7,
    secretTips: [
      'Sear the pork belly skin-side down first, skin crackled like parchment — that is the Peranakan texture secret.',
      'Caramelize the rock sugar until it smells of toffee but not smoke; burnt sugar ruins the whole pot.',
      'Do not lift the lid during the first 30 minutes of braise — Ah Gong says the aromatics "need to settle in".',
      'Taste the sauce at the halfway point and adjust with hot water, not raw water — cold water toughens the belly.',
    ],
    ingredients: [
      {
        id: 'teb-ing-1',
        name: 'Pork belly, 2 cm cubes',
        originalPhrase: 'belly one, cut proper块 size, cannot too thin',
        originalLanguage: 'Hokkien-English',
        calibratedAmount: '800 g skin-on pork belly, 2 cm cubes',
        numericAmount: 800,
        unit: 'g',
        visualEvidence: 'Whole slab weighed on the bench scale (tare shown at frame 1) before cubing; cube size matched to Ah Gong\'s thumb-width demonstration.',
        timestampSec: 12,
        confidence: 'high',
        mismatchAlert: null,
      },
      {
        id: 'teb-ing-2',
        name: 'Dark caramel soy sauce (老抽)',
        originalPhrase: 'one splash dark soy, cannot too much',
        originalLanguage: 'Singlish-Hokkien',
        calibratedAmount: '2 tbsp (30 ml)',
        numericAmount: 2,
        unit: 'tbsp',
        visualEvidence: 'Bottle poured in a slow controlled stream for ~4 s over the seared pork; liquid level rise in pot measured against fill-line markings.',
        timestampSec: 1440,
        confidence: 'high',
        mismatchAlert:
          'Spoken "one splash" vs measured ~2 tbsp (30 ml) poured slowly. The fuller pour is what builds the mahogany glaze colour — trust the hand, not the mouth.',
      },
      {
        id: 'teb-ing-3',
        name: 'Light soy sauce',
        originalPhrase: 'light soy the normal one, see colour lah',
        originalLanguage: 'Singlish',
        calibratedAmount: '3 tbsp (45 ml)',
        numericAmount: 3,
        unit: 'tbsp',
        visualEvidence: 'Three standard pours with the bottle visibly returning upright between each; sauce colour cross-checked against reference broth frame.',
        timestampSec: 1500,
        confidence: 'medium',
        mismatchAlert: null,
      },
      {
        id: 'teb-ing-4',
        name: 'Rock sugar (黄冰糖)',
        originalPhrase: 'the sweet kind, enough to balance the soy',
        originalLanguage: 'Singlish-Hokkien',
        calibratedAmount: '35 g yellow rock sugar',
        numericAmount: 35,
        unit: 'g',
        visualEvidence: 'Palm-held chunk count (6 pieces ≈ 35 g) before dropping into the sugar-caramelizing stage.',
        timestampSec: 90,
        confidence: 'medium',
        mismatchAlert: null,
      },
      {
        id: 'teb-ing-5',
        name: 'Whole garlic bulb, skin on',
        originalPhrase: 'garlic one整粒, skin on, later pick out',
        originalLanguage: 'Singlish',
        calibratedAmount: '1 whole bulb (≈10 cloves), skins on',
        numericAmount: 1,
        unit: 'bulb',
        visualEvidence: 'Single intact bulb placed around the pork; cloves remain whole and golden after braise, confirming skin-on method.',
        timestampSec: 1470,
        confidence: 'high',
        mismatchAlert: null,
      },
      {
        id: 'teb-ing-6',
        name: 'Star anise & cinnamon stick',
        originalPhrase: 'two bits of star anise, one finger cinnamon',
        originalLanguage: 'Singlish-Malay',
        calibratedAmount: '2 star anise pods + 1 5 cm cinnamon stick',
        numericAmount: 2,
        unit: 'pods + stick',
        visualEvidence: 'Exactly two pods dropped (counted frame-by-frame); cinnamon snapped to a finger-length piece visible in the hand.',
        timestampSec: 1476,
        confidence: 'high',
        mismatchAlert: null,
      },
      {
        id: 'teb-ing-7',
        name: 'Five-spice powder',
        originalPhrase: 'secubit five-spice, sikit je',
        originalLanguage: 'Malay-Singlish',
        calibratedAmount: '½ tsp (1 g)',
        numericAmount: 0.5,
        unit: 'tsp',
        visualEvidence: 'Pinched three-finger dusting over the pot; light dusting consistent with half a teaspoon.',
        timestampSec: 1482,
        confidence: 'low',
        mismatchAlert: null,
      },
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Sear the belly, skin down',
        startSec: 0,
        keyframeSec: 90,
        endSec: 180,
        originalQuote: 'Pork belly皮朝下先，煎到金黄，油自己出来。不用加很多油。',
        phoneticQuote: 'Pork belly pi zao xia xian, jian dao jinhuang, you ziji chulai. Buyong jia hen duo you.',
        englishTranslation: 'Pork belly skin-side down first, sear until golden, the fat renders out on its own. No need for much oil.',
        calibratedInstruction:
          'Sear 800 g skin-on belly cubes skin-side down in a dry cold-start pot over medium heat for ~5 min until fat renders and skin crackles golden; flip briefly and brown other sides.',
        heatLevel: 'medium',
        durationSec: 300,
        sensoryCues: {
          visual: 'Skin shrinking and blistering to parchment-gold; pool of rendered fat clearing around the cubes.',
          audio: 'Gentle fat-render bubbling maturing into an active crackle of the skin.',
          aromaOrTexture: 'Rich pork-fat aroma, no scorch; skin should snap when prodded with chopsticks.',
        },
        calibrationReasoning:
          'Render pool measured against pot fill-lines across frames 30–150 s; skin colour matched to Ah Gong\'s reference "golden" frame at 165 s.',
        keyframeUrl: T(1, 'Sear the Belly, Skin Down', 'Step 1 · Render & crackle the skin'),
      },
      {
        stepNumber: 2,
        title: 'Caramelize the rock sugar',
        startSec: 180,
        keyframeSec: 240,
        endSec: 330,
        originalQuote: '黄冰糖落下去，炒到emerald色，好像caramel这样，不要焦。',
        phoneticQuote: 'Huang bingtang luo xiaqu, chao dao xiangse, haoxiang caramel zheyang, buyao jiao.',
        englishTranslation: 'Drop in the rock sugar, stir-fry until it smells fragrant, like caramel — do not burn it.',
        calibratedInstruction:
          'Push pork aside, melt 35 g rock sugar in the rendered fat over medium-low heat, stirring until amber-toffee coloured (≈90 s); burn immediately if it darkens past mahogany.',
        heatLevel: 'medium-low',
        durationSec: 150,
        sensoryCues: {
          visual: 'Sugar going from cloudy shards to clear to bubbling amber lacquer coating the pot base.',
          audio: 'Initial crackle of solids softening into a smooth wet simmer-bubble.',
          aromaOrTexture: 'Toffee-caramel sweetness; smoke = burnt, stop and restart with fresh fat.',
        },
        calibrationReasoning:
          'Colour ramp tracked frame-by-frame: amber first reached at ~250 s, peak fragrance at 290 s; Ah Gong himself fans the pot at 300 s to hold the heat down.',
        keyframeUrl: J(2, 'Sugar to Toffee Amber', 'Step 2 · Caramelise, do not burn'),
      },
      {
        stepNumber: 3,
        title: 'Splash the dark soy',
        startSec: 330,
        keyframeSec: 400,
        endSec: 480,
        originalQuote: 'Dark soy one splash——看这个色，红红黑黑这样才对。加light soy调和。',
        phoneticQuote: 'Dark soy yi zhan — kan zhege se, honghong heihei zheyang cai dui. Jia light soy tiaohuo.',
        englishTranslation: 'One splash of dark soy — look at this colour, this red-dark tone is right. Add light soy to balance.',
        calibratedInstruction:
          'Pour in 30 ml dark soy and 45 ml light soy around the pot rim; stir-coat every cube for 60 s so the sauce lacquers before liquid is added.',
        heatLevel: 'medium',
        durationSec: 150,
        sensoryCues: {
          visual: 'Sauce hitting hot fat and frothing dark; cubes turning from gold to polished mahogany.',
          audio: 'Sharp sizzle-catch as soy meets hot fat, then a thick glub-glub of coating sauce.',
          aromaOrTexture: 'Malty soy aroma blooming sweet, not sharp; every surface should shine.',
        },
        calibrationReasoning:
          'Pour rate measured from bottle-tilt duration (~4 s at visible stream width); coating completeness verified at the 460 s frame where no pale patches remain.',
        keyframeUrl: T(3, 'Mahogany in the Making', 'Step 3 · Dark soy, lacquer every cube'),
      },
      {
        stepNumber: 4,
        title: 'Aromatics in, lid on',
        startSec: 480,
        keyframeSec: 560,
        endSec: 640,
        originalQuote: '蒜头整粒，两粒八角，cinnamon一条，五香secubit。水盖过面，盖起来burn。',
        phoneticQuote: 'Suantou zheng li, liang li bajiao, cinnamon yitiao, wuxiang secubit. Shui gai guo mian, gai qilai men.',
        englishTranslation: 'Whole garlic, two star anise, one finger of cinnamon, a pinch of five-spice. Water to cover, put the lid on and braise.',
        calibratedInstruction:
          'Add the whole garlic bulb, 2 star anise, 5 cm cinnamon, ½ tsp five-spice and hot water to just cover the pork; bring to a bare simmer and braise covered 30 min without lifting the lid.',
        heatLevel: 'low',
        durationSec: 1800,
        sensoryCues: {
          visual: 'Liquid at a lazy simmer with occasional burp; lid fogging then weeping down the earthenware sides.',
          audio: 'Soft periodic glub of the braise under the heavy lid; no rolling boil allowed.',
          aromaOrTexture: 'Star anise and garlic sweetness steaming through the lid seams; pork should be yielding to a chopstick.',
        },
        calibrationReasoning:
          'Water line read against pot markings at 500 s (just above the cubes); simmer confirmed by bubble-frequency count through fogged lid frames 560–640 s.',
        keyframeUrl: J(4, 'Lid On, Fire Down', 'Step 4 · The long quiet braise'),
      },
      {
        stepNumber: 5,
        title: 'Reduce to a glossy glaze',
        startSec: 640,
        keyframeSec: 720,
        endSec: 800,
        originalQuote: 'Open盖，大火burn到稠稠gaumya。肉入口即化，才可以起锅。',
        phoneticQuote: 'Open gai, da huo men dao chouchou — gau! Rou ru kou ji hua, cai keyi qiguo.',
        englishTranslation: 'Open the lid, reduce on high heat until thick and glossy. The pork must melt in the mouth before you take it off the heat.',
        calibratedInstruction:
          'Uncover and reduce over high heat 8–10 min, spooning glaze over the pork, until sauce coats a spoon nappily (≈3× volume reduction); rest 5 min before serving over rice.',
        heatLevel: 'high',
        durationSec: 600,
        sensoryCues: {
          visual: 'Sauce thickening to a镜面 gloss clinging in slow ribbons off the ladle; pork edges translucent.',
          audio: 'From thin slosh to a slow deliberate blorp-blorp of reducing glaze.',
          aromaOrTexture: 'Concentrated sweet-savoury caramel; pork should slide apart with a spoon press, melting not chewing.',
        },
        calibrationReasoning:
          'Volume at 640 s measured against pot fill-line, compared to final 780 s frame showing ⅓ remaining; doneness confirmed by chopstick-penetration test on video.',
        keyframeUrl: T(5, 'Reduce to Mirror Gloss', 'Step 5 · The finish, slowly'),
      },
    ],
    dialectGlossary: [
      {
        term: 'tau eu bak (豆油肉)',
        language: 'Hokkien',
        literalMeaning: 'soy sauce (tau eu = 豆油) meat (bak)',
        cookingMeaning: 'Hokkien soy-braised pork belly, the Peranakan CNY centrepiece; darker and sweeter than Cantonese lou rou.',
      },
      {
        term: 'tumis',
        language: 'Malay',
        literalMeaning: 'to sauté aromatics slowly',
        cookingMeaning: 'The Malay technique Ah Gong borrows — gently frying garlic until fragrant before liquids go in.',
      },
      {
        term: 'gau (厚)',
        language: 'Hokkien-influenced Singlish',
        literalMeaning: 'thick',
        cookingMeaning: 'Desired sauce consistency after reduction: thick enough to coat the pork and spoon, not pour.',
      },
      {
        term: 'agak-agak',
        language: 'Malay / Singlish',
        literalMeaning: 'estimate / by feel',
        cookingMeaning: 'Ah Gong\'s "one splash" and "secubit" — here calibrated to 2 tbsp dark soy and ½ tsp five-spice.',
      },
    ],
    modelUsed: 'gemini-4-hydrogen',
    createdAt: new Date('2026-02-14T09:00:00Z').toISOString(),
    isSample: true,
  },
];
