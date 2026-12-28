import { sql } from "drizzle-orm";
import {
  createBrand,
  createCategory,
  createProduct,
  createRegion,
  createVariant,
  listCatalogAdminDirectory,
  setProductStatus,
  setVariantStatus,
} from "../src/modules/catalog";
import type { AdminContext, FulfillmentMethod, ProductType } from "../src/modules/catalog";
import { systemClock } from "../src/platform/clock";
import { parseEnv } from "../src/platform/config/env";
import { createDatabase } from "../src/platform/db";
import { tomanToRial } from "../src/platform/money";

interface SampleVariant {
  sku: string;
  name: string;
  regionCode: string;
  faceValue?: number;
  faceCurrency?: string;
  priceToman: number;
  salePriceToman?: number;
  fulfillmentMethod: FulfillmentMethod;
}

interface SampleProduct {
  slug: string;
  name: string;
  type: ProductType;
  catalogGroup: "game-gift-card" | "app-gift-card" | "trial-accounts";
  brandSlug: string;
  categorySlug: string;
  description: string;
  variants: SampleVariant[];
}

const SAMPLE_CATEGORIES = [
  { slug: "game-gift-card", name: "گیفت‌کارت بازی", sortOrder: 1 },
  { slug: "app-gift-card", name: "گیفت‌کارت اپلیکیشن", sortOrder: 2 },
  { slug: "trial-accounts", name: "کارت پرداخت تریال", sortOrder: 3 },
];

const SAMPLE_REGIONS = [
  { code: "US", name: "آمریکا (United States)" },
  { code: "TR", name: "ترکیه (Turkey)" },
  { code: "EU", name: "اروپا (Europe)" },
  { code: "DE", name: "آلمان (Germany)" },
  { code: "UK", name: "انگلیس (United Kingdom)" },
  { code: "AE", name: "امارات (UAE)" },
  { code: "GLOBAL", name: "جهانی (Worldwide)" },
];

const SAMPLE_BRANDS = [
  // 13 Gift Cards
  { slug: "xbox", name: "Xbox" },
  { slug: "playstation", name: "PlayStation" },
  { slug: "steam", name: "Steam" },
  { slug: "apple", name: "Apple" },
  { slug: "google-play", name: "Google Play" },
  { slug: "razer-gold", name: "Razer Gold" },
  { slug: "roblox", name: "Roblox" },
  { slug: "pubg", name: "PUBG UC" },
  { slug: "free-fire", name: "Free Fire" },
  { slug: "amazon", name: "Amazon" },
  { slug: "spotify", name: "Spotify" },
  { slug: "netflix", name: "Netflix" },
  { slug: "chatgpt", name: "ChatGPT" },
  // 13 Virtual Visa Trial Services
  { slug: "adobe", name: "Adobe" },
  { slug: "vercel", name: "Vercel" },
  { slug: "canva", name: "Canva" },
  { slug: "linkedin", name: "LinkedIn" },
  { slug: "microsoft-365", name: "Microsoft 365" },
  { slug: "semrush", name: "Semrush" },
  { slug: "coursera", name: "Coursera" },
  { slug: "booking", name: "Booking" },
  { slug: "apple-music", name: "Apple Music" },
  { slug: "soundcloud", name: "SoundCloud" },
  { slug: "manychat", name: "Manychat" },
  { slug: "whoop", name: "WHOOP" },
];

const TRIAL_PRODUCTS: SampleProduct[] = [
  { slug: "adobe-trial-card", name: "کارت پرداخت تریال Adobe", brandSlug: "adobe", desc: "کارت ویزای مجازی آمریکا جهت فعال‌سازی دوره آزمایشی Adobe Creative Cloud بدون نیاز به پسورد اکانت." },
  { slug: "vercel-trial-card", name: "کارت پرداخت تریال Vercel", brandSlug: "vercel", desc: "ویزا کارت پیش‌پرداخت آمریکا برای فعال‌سازی دوره ۱۴ روزه Vercel Pro بدون نیاز به دسترسی GitHub." },
  { slug: "canva-trial-card", name: "کارت پرداخت تریال Canva", brandSlug: "canva", desc: "کارت ویزای مجازی آمریکا جهت فعال‌سازی دوره آزمایشی Canva Pro با آدرس بیلینگ استاندارد آمریکا." },
  { slug: "linkedin-trial-card", name: "کارت پرداخت تریال LinkedIn", brandSlug: "linkedin", desc: "کارت پرداخت ویزا آمریکا جهت فعال‌سازی تریال LinkedIn Premium Career و Sales Navigator." },
  { slug: "microsoft-365-trial-card", name: "کارت پرداخت تریال Microsoft 365", brandSlug: "microsoft-365", desc: "ویزا کارت مجازی آمریکا برای فعال‌سازی دوره آزمایشی Microsoft 365 و فضای ابری OneDrive." },
  { slug: "semrush-trial-card", name: "کارت پرداخت تریال Semrush", brandSlug: "semrush", desc: "کارت ویزا پیش‌پرداخت آمریکا جهت فعال‌سازی دوره تریال ابزار سئو Semrush Pro/Guru." },
  { slug: "coursera-trial-card", name: "کارت پرداخت تریال Coursera", brandSlug: "coursera", desc: "ویزا کارت مجازی آمریکا برای ثبت‌نام در دوره آزمایشی ۷ روزه دوره‌های تخصصی Coursera Plus." },
  { slug: "booking-trial-card", name: "کارت پرداخت تریال Booking", brandSlug: "booking", desc: "کارت ویزا پیش‌پرداخت آمریکا جهت احراز کارت در رزروهای آزمایشی و سرویس‌های Booking." },
  { slug: "spotify-trial-card", name: "کارت پرداخت تریال Spotify", brandSlug: "spotify", desc: "ویزا کارت مجازی آمریکا برای فعال‌سازی دوره آزمایشی Spotify Premium آمریکا." },
  { slug: "apple-music-trial-card", name: "کارت پرداخت تریال Apple Music", brandSlug: "apple-music", desc: "کارت پرداخت ویزا آمریکا جهت فعال‌سازی دوره تریال Apple Music روی اپل‌آیدی آمریکا." },
  { slug: "soundcloud-trial-card", name: "کارت پرداخت تریال SoundCloud", brandSlug: "soundcloud", desc: "ویزا کارت پیش‌پرداخت آمریکا برای فعال‌سازی دوره آزمایشی SoundCloud Go+ و Next Pro." },
  { slug: "manychat-trial-card", name: "کارت پرداخت تریال Manychat", brandSlug: "manychat", desc: "کارت ویزای مجازی آمریکا جهت فعال‌سازی تریال Manychat Pro برای اتوماسیون اینستاگرام و تلگرام." },
  { slug: "whoop-trial-card", name: "کارت پرداخت تریال اپلیکیشن WHOOP", brandSlug: "whoop", desc: "ویزا کارت مجازی آمریکا برای فعال‌سازی دوره آزمایشی اپلیکیشن سلامتی و ورزشی WHOOP." },
].map((t) => ({
  slug: t.slug,
  name: t.name,
  type: "DIGITAL_SERVICE",
  catalogGroup: "trial-accounts",
  brandSlug: t.brandSlug,
  categorySlug: "trial-accounts",
  description: t.desc,
  variants: [
    {
      sku: `TRL-${t.brandSlug.toUpperCase().replace(/[^A-Z0-9]/g, "")}-US`,
      name: `${t.name} (ویزا آمریکا)`,
      regionCode: "US",
      priceToman: 1_190_000,
      fulfillmentMethod: "MANUAL",
    },
  ],
}));

const GIFT_CARD_PRODUCTS: SampleProduct[] = [
  {
    slug: "xbox-gift-card",
    name: "گیفت‌کارت ایکس‌باکس (Xbox)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "xbox",
    categorySlug: "game-gift-card",
    description: "قابل استفاده برای خرید بازی‌های ایکس‌باکس، ویندوز و تمدید اشتراک Xbox Game Pass Ultimate.",
    variants: [
      { sku: "XBX-US-10", name: "ایکس‌باکس ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 880_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "XBX-US-25", name: "ایکس‌باکس ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_190_000, salePriceToman: 2_050_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "XBX-US-50", name: "ایکس‌باکس ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_350_000, salePriceToman: 3_920_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "XBX-EU-25", name: "ایکس‌باکس ۲۵ یورویی اروپا", regionCode: "EU", faceValue: 25, faceCurrency: "EUR", priceToman: 2_390_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "playstation-gift-card",
    name: "گیفت‌کارت پلی‌استیشن (PSN)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "playstation",
    categorySlug: "game-gift-card",
    description: "شارژ رسمی اکانت PlayStation Store برای خرید بازی، اشتراک PS Plus و آیتم‌های درون‌برنامه‌ای با تحویل آنی کد.",
    variants: [
      { sku: "PSN-US-10", name: "پلی‌استیشن ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 890_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PSN-US-25", name: "پلی‌استیشن ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_210_000, salePriceToman: 2_090_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PSN-US-50", name: "پلی‌استیشن ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_390_000, salePriceToman: 3_990_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PSN-US-100", name: "پلی‌استیشن ۱۰۰ دلاری آمریکا", regionCode: "US", faceValue: 100, faceCurrency: "USD", priceToman: 8_750_000, salePriceToman: 7_890_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "steam-wallet-gift-card",
    name: "گیفت‌کارت استیم والت (Steam)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "steam",
    categorySlug: "game-gift-card",
    description: "شارژ سریع کیف پول استیم در ریجن‌های آمریکا، ترکیه، اروپا و جهانی برای خرید بازی‌های PC و مارکت استیم.",
    variants: [
      { sku: "STM-US-5", name: "استیم ۵ دلاری آمریکا", regionCode: "US", faceValue: 5, faceCurrency: "USD", priceToman: 465_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-US-10", name: "استیم ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 910_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-US-20", name: "استیم ۲۰ دلاری آمریکا", regionCode: "US", faceValue: 20, faceCurrency: "USD", priceToman: 1_820_000, salePriceToman: 1_690_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-US-50", name: "استیم ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_520_000, salePriceToman: 4_150_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-TR-10", name: "استیم ۱۰ دلاری ریجن ترکیه", regionCode: "TR", faceValue: 10, faceCurrency: "USD", priceToman: 885_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-TR-20", name: "استیم ۲۰ دلاری ریجن ترکیه", regionCode: "TR", faceValue: 20, faceCurrency: "USD", priceToman: 1_760_000, salePriceToman: 1_650_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "STM-GLB-10", name: "استیم ۱۰ دلاری جهانی", regionCode: "GLOBAL", faceValue: 10, faceCurrency: "USD", priceToman: 920_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "apple-gift-card",
    name: "گیفت‌کارت اپل و آیتونز (Apple)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "apple",
    categorySlug: "app-gift-card",
    description: "شارژ اپل آیدی برای App Store، فضای iCloud+ و سرویس‌های اپل در ریجن‌های آلمان، انگلیس و آمریکا.",
    variants: [
      { sku: "APL-DE-10", name: "اپل ۱۰ یورویی آلمان", regionCode: "DE", faceValue: 10, faceCurrency: "EUR", priceToman: 1_040_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "APL-DE-25", name: "اپل ۲۵ یورویی آلمان", regionCode: "DE", faceValue: 25, faceCurrency: "EUR", priceToman: 2_580_000, salePriceToman: 2_390_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "APL-UK-15", name: "اپل ۱۵ پوندی انگلیس", regionCode: "UK", faceValue: 15, faceCurrency: "GBP", priceToman: 1_790_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "APL-US-10", name: "اپل ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 905_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "APL-US-25", name: "اپل ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_250_000, salePriceToman: 2_120_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "APL-US-50", name: "اپل ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_480_000, salePriceToman: 4_190_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "google-play-gift-card",
    name: "گیفت‌کارت گوگل‌پلی (Google Play)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "google-play",
    categorySlug: "app-gift-card",
    description: "خرید اپلیکیشن، بازی و اشتراک‌های اندرویدی از فروشگاه رسمی Google Play با تحویل فوری.",
    variants: [
      { sku: "GPL-US-10", name: "گوگل‌پلی ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 920_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "GPL-US-25", name: "گوگل‌پلی ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_280_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "GPL-US-50", name: "گوگل‌پلی ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_550_000, salePriceToman: 4_290_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "razer-gold-gift-card",
    name: "گیفت‌کارت ریزر گلد (Razer Gold)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "razer-gold",
    categorySlug: "game-gift-card",
    description: "شارژ پین رسمی Razer Gold گلوبال برای پابجی موبایل، ولورانت، فری‌فایر و صدها بازی آنلاین محبوب.",
    variants: [
      { sku: "RZR-GLB-10", name: "ریزر گلد ۱۰ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 10, faceCurrency: "USD", priceToman: 895_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "RZR-GLB-25", name: "ریزر گلد ۲۵ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 25, faceCurrency: "USD", priceToman: 2_230_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "RZR-GLB-50", name: "ریزر گلد ۵۰ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 50, faceCurrency: "USD", priceToman: 4_420_000, salePriceToman: 4_190_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "pubg-mobile-uc-gift-card",
    name: "گیفت‌کارت پابجی موبایل (PUBG UC)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "pubg",
    categorySlug: "game-gift-card",
    description: "کد رسمی ریدیم UC پابجی موبایل (ریجن جهانی Worldwide) قابل فعال‌سازی فوری در سایت رسمی Midasbuy.",
    variants: [
      { sku: "PBG-WW-60", name: "۶۰ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 60, faceCurrency: "XUC", priceToman: 95_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PBG-WW-325", name: "۳۲۵ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 325, faceCurrency: "XUC", priceToman: 390_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PBG-WW-660", name: "۶۶۰ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 660, faceCurrency: "XUC", priceToman: 780_000, salePriceToman: 745_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PBG-WW-1800", name: "۱۸۰۰ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 1800, faceCurrency: "XUC", priceToman: 2_090_000, salePriceToman: 1_940_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PBG-WW-3850", name: "۳۸۵۰ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 3850, faceCurrency: "XUC", priceToman: 4_250_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "PBG-WW-8100", name: "۸۱۰۰ یوسی پابجی موبایل", regionCode: "GLOBAL", faceValue: 8100, faceCurrency: "XUC", priceToman: 8_490_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "free-fire-gift-card",
    name: "گیفت‌کارت فری‌فایر (Free Fire)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "free-fire",
    categorySlug: "game-gift-card",
    description: "شارژ سریع جم (الماس) فری‌فایر ریجن جهانی با کد رسمی گارنا و تحویل آنی در پنل.",
    variants: [
      { sku: "FFR-WW-100", name: "۱۰۰ جم فری‌فایر", regionCode: "GLOBAL", faceValue: 100, faceCurrency: "XDM", priceToman: 115_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "FFR-WW-520", name: "۵۲۰ جم فری‌فایر", regionCode: "GLOBAL", faceValue: 520, faceCurrency: "XDM", priceToman: 479_000, salePriceToman: 449_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "FFR-WW-1060", name: "۱۰۶۰ جم فری‌فایر", regionCode: "GLOBAL", faceValue: 1060, faceCurrency: "XDM", priceToman: 940_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "roblox-gift-card",
    name: "گیفت‌کارت روبلاکس (Roblox)",
    type: "GIFT_CARD",
    catalogGroup: "game-gift-card",
    brandSlug: "roblox",
    categorySlug: "game-gift-card",
    description: "شارژ رسمی Robux و اشتراک Roblox Premium با کد دیجیتال اورجینال و تحویل فوری.",
    variants: [
      { sku: "RBX-US-10", name: "روبلاکس ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 880_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "RBX-US-25", name: "روبلاکس ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_190_000, salePriceToman: 2_040_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "RBX-US-50", name: "روبلاکس ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_350_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "amazon-gift-card",
    name: "گیفت‌کارت آمازون (Amazon)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "amazon",
    categorySlug: "app-gift-card",
    description: "خرید کالا، کتاب‌های کیندل و اشتراک Prime از فروشگاه رسمی Amazon آمریکا و اروپا.",
    variants: [
      { sku: "AMZ-US-10", name: "آمازون ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 910_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "AMZ-US-25", name: "آمازون ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_260_000, salePriceToman: 2_140_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "AMZ-US-50", name: "آمازون ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_490_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "spotify-gift-card",
    name: "گیفت‌کارت اسپاتیفای (Spotify)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "spotify",
    categorySlug: "app-gift-card",
    description: "فعال‌سازی اشتراک رسمی Spotify Premium بدون تبلیغات در ریجن‌های آمریکا و اروپا.",
    variants: [
      { sku: "SPT-US-10", name: "اسپاتیفای ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 890_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "SPT-US-30", name: "اسپاتیفای ۳۰ دلاری آمریکا", regionCode: "US", faceValue: 30, faceCurrency: "USD", priceToman: 2_650_000, salePriceToman: 2_450_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "SPT-US-60", name: "اسپاتیفای ۶۰ دلاری آمریکا", regionCode: "US", faceValue: 60, faceCurrency: "USD", priceToman: 5_290_000, salePriceToman: 4_790_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "netflix-gift-card",
    name: "گیفت‌کارت نتفلیکس (Netflix)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "netflix",
    categorySlug: "app-gift-card",
    description: "شارژ مستقیم اشتراک رسمی Netflix با کیفیت 4K بدون نیاز به کارت بانکی بین‌المللی.",
    variants: [
      { sku: "NFL-US-15", name: "نتفلیکس ۱۵ دلاری آمریکا", regionCode: "US", faceValue: 15, faceCurrency: "USD", priceToman: 1_360_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "NFL-US-25", name: "نتفلیکس ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_250_000, salePriceToman: 2_090_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "NFL-US-50", name: "نتفلیکس ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_480_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
  {
    slug: "chatgpt-redeem-code",
    name: "گیفت‌کارت ChatGPT (Redeem Code)",
    type: "GIFT_CARD",
    catalogGroup: "app-gift-card",
    brandSlug: "chatgpt",
    categorySlug: "app-gift-card",
    description: "کد اعتبار رسمی ChatGPT آمریکا برای فعال‌سازی و تمدید اشتراک هوش مصنوعی بدون نیاز به کارت بین‌المللی.",
    variants: [
      { sku: "CGP-US-20", name: "کد ریدیم ۲۰ دلاری ChatGPT آمریکا", regionCode: "US", faceValue: 20, faceCurrency: "USD", priceToman: 1_890_000, salePriceToman: 1_790_000, fulfillmentMethod: "AUTO_CODE" },
      { sku: "CGP-US-50", name: "کد ریدیم ۵۰ دلاری ChatGPT آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_690_000, fulfillmentMethod: "AUTO_CODE" },
    ],
  },
];

const ALL_PRODUCTS: SampleProduct[] = [...GIFT_CARD_PRODUCTS, ...TRIAL_PRODUCTS];

/**
 * Operator-only Verifex-aligned sample catalog seeder (13 Gift Cards + 13 Visa Trial Cards).
 * Requires `--confirm-sample-catalog` so it can never be triggered accidentally.
 */
async function main(): Promise<void> {
  if (!process.argv.includes("--confirm-sample-catalog")) {
    throw new Error("Refusing to seed sample catalog without explicit --confirm-sample-catalog flag.");
  }

  const env = parseEnv(process.env);
  const handle = createDatabase(env.DATABASE_URL, 2);
  try {
    const ownerRes = await handle.db.execute(
      sql`select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id
           where r.name = 'owner' and ur.revoked_at is null and u.status = 'ACTIVE' order by u.created_at asc limit 1`,
    );
    const ownerId = (ownerRes.rows[0] as { id?: string } | undefined)?.id;
    if (!ownerId) {
      throw new Error("No active OWNER staff user found. Run bootstrap-owner first.");
    }

    const adminCtx: AdminContext = {
      db: handle.db,
      clock: systemClock,
      actor: { type: "ADMIN", id: ownerId },
      authorize: async () => undefined,
    };

    let dir = await listCatalogAdminDirectory(handle.db);
    const catBySlug = new Map(dir.categories.map((c) => [c.slug, c.id]));
    const brandBySlug = new Map(dir.brands.map((b) => [b.slug, b.id]));
    const regionByCode = new Map(dir.regions.map((r) => [r.code.toUpperCase(), r.id]));

    for (const c of SAMPLE_CATEGORIES) {
      if (!catBySlug.has(c.slug)) {
        const res = await createCategory(adminCtx, c);
        catBySlug.set(c.slug, res.id);
      }
    }
    for (const b of SAMPLE_BRANDS) {
      if (!brandBySlug.has(b.slug)) {
        const res = await createBrand(adminCtx, b);
        brandBySlug.set(b.slug, res.id);
      }
    }
    for (const r of SAMPLE_REGIONS) {
      if (!regionByCode.has(r.code)) {
        const res = await createRegion(adminCtx, r);
        regionByCode.set(r.code, res.id);
      }
    }

    dir = await listCatalogAdminDirectory(handle.db);
    const prodBySlug = new Map(dir.products.map((p) => [p.slug, p]));
    let createdProducts = 0;
    let createdVariants = 0;

    for (const sp of ALL_PRODUCTS) {
      const existing = prodBySlug.get(sp.slug);
      let productId = existing?.id;
      if (!productId) {
        const res = await createProduct(adminCtx, {
          type: sp.type,
          brandId: brandBySlug.get(sp.brandSlug)!,
          categoryId: catBySlug.get(sp.categorySlug)!,
          slug: sp.slug,
          name: sp.name,
          description: sp.description,
        });
        productId = res.id;
        await setProductStatus(adminCtx, productId, "PUBLISHED", "Sample staging storefront catalog seed");
        createdProducts++;
      } else if (existing && existing.status === "DRAFT") {
        await setProductStatus(adminCtx, productId, "PUBLISHED", "Publish sample staging storefront product");
      }

      const existingSkus = new Set((existing?.variants ?? []).map((v) => v.sku));
      for (const sv of sp.variants) {
        if (existingSkus.has(sv.sku)) continue;
        const vRes = await createVariant(adminCtx, productId, {
          sku: sv.sku,
          name: sv.name,
          fulfillmentMethod: sv.fulfillmentMethod,
          regionId: regionByCode.get(sv.regionCode),
          ...(sv.faceValue !== undefined && sv.faceCurrency !== undefined
            ? { faceValue: sv.faceValue, faceCurrency: sv.faceCurrency }
            : {}),
          attrs: { catalog_group: sp.catalogGroup },
          price: Number(tomanToRial(sv.priceToman)),
          ...(sv.salePriceToman ? { salePrice: Number(tomanToRial(sv.salePriceToman)) } : {}),
        });
        await setVariantStatus(adminCtx, vRes.id, "PUBLISHED", "Publish sample staging variant");
        createdVariants++;
      }
    }

    console.log(JSON.stringify({ ok: true, ownerId, createdProducts, createdVariants }));
  } finally {
    await handle.close();
  }
}

main().catch((e: unknown) => {
  console.error("seed-sample-catalog failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
