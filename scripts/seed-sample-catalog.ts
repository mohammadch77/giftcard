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
import type { AdminContext } from "../src/modules/catalog";
import { systemClock } from "../src/platform/clock";
import { parseEnv } from "../src/platform/config/env";
import { createDatabase } from "../src/platform/db";
import { tomanToRial } from "../src/platform/money";

interface SampleVariant {
  sku: string;
  name: string;
  regionCode: string;
  faceValue: number;
  faceCurrency: string;
  priceToman: number;
  salePriceToman?: number;
}

interface SampleProduct {
  slug: string;
  name: string;
  brandSlug: string;
  categorySlug: string;
  description: string;
  variants: SampleVariant[];
}

const SAMPLE_CATEGORIES = [
  { slug: "gaming-gift-cards", name: "گیفت‌کارت گیمینگ", sortOrder: 1 },
  { slug: "digital-gift-cards", name: "گیفت‌کارت دیجیتال و فروشگاه", sortOrder: 2 },
  { slug: "music-streaming", name: "موسیقی و سرگرمی", sortOrder: 3 },
];

const SAMPLE_REGIONS = [
  { code: "US", name: "آمریکا (United States)" },
  { code: "TR", name: "ترکیه (Turkey)" },
  { code: "EU", name: "اروپا (Europe)" },
  { code: "AE", name: "امارات (UAE)" },
  { code: "GLOBAL", name: "جهانی (Global)" },
];

const SAMPLE_BRANDS = [
  { slug: "playstation", name: "PlayStation" },
  { slug: "steam", name: "Steam" },
  { slug: "xbox", name: "Xbox" },
  { slug: "apple", name: "Apple" },
  { slug: "google-play", name: "Google Play" },
  { slug: "razer-gold", name: "Razer Gold" },
  { slug: "nintendo", name: "Nintendo" },
  { slug: "spotify", name: "Spotify" },
];

const SAMPLE_PRODUCTS: SampleProduct[] = [
  {
    slug: "playstation-gift-card",
    name: "گیفت‌کارت پلی‌استیشن (PlayStation)",
    brandSlug: "playstation",
    categorySlug: "gaming-gift-cards",
    description: "شارژ رسمی اکانت PlayStation Store برای خرید بازی، اشتراک PS Plus و آیتم‌های درون‌برنامه‌ای با تحویل آنی کد.",
    variants: [
      { sku: "PSN-US-10", name: "پلی‌استیشن ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 890_000 },
      { sku: "PSN-US-25", name: "پلی‌استیشن ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_210_000, salePriceToman: 2_090_000 },
      { sku: "PSN-US-50", name: "پلی‌استیشن ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_390_000, salePriceToman: 3_990_000 },
      { sku: "PSN-US-100", name: "پلی‌استیشن ۱۰۰ دلاری آمریکا", regionCode: "US", faceValue: 100, faceCurrency: "USD", priceToman: 8_750_000, salePriceToman: 7_890_000 },
    ],
  },
  {
    slug: "steam-wallet-gift-card",
    name: "گیفت‌کارت استیم والت (Steam)",
    brandSlug: "steam",
    categorySlug: "gaming-gift-cards",
    description: "شارژ سریع و مستقیم کیف پول استیم برای خرید هزاران بازی PC، اسکین‌های CS2 و آیتم‌های مارکت استیم.",
    variants: [
      { sku: "STM-US-5", name: "استیم ۵ دلاری آمریکا", regionCode: "US", faceValue: 5, faceCurrency: "USD", priceToman: 465_000 },
      { sku: "STM-US-10", name: "استیم ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 910_000 },
      { sku: "STM-US-20", name: "استیم ۲۰ دلاری آمریکا", regionCode: "US", faceValue: 20, faceCurrency: "USD", priceToman: 1_820_000, salePriceToman: 1_690_000 },
      { sku: "STM-US-50", name: "استیم ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_520_000, salePriceToman: 4_150_000 },
      { sku: "STM-TR-10", name: "استیم ۱۰ دلاری ریجن ترکیه", regionCode: "TR", faceValue: 10, faceCurrency: "USD", priceToman: 885_000 },
    ],
  },
  {
    slug: "xbox-gift-card",
    name: "گیفت‌کارت ایکس‌باکس (Xbox)",
    brandSlug: "xbox",
    categorySlug: "gaming-gift-cards",
    description: "قابل استفاده برای خرید بازی‌های ایکس‌باکس، ویندوز و تمدید اشتراک Xbox Game Pass Ultimate.",
    variants: [
      { sku: "XBX-US-10", name: "ایکس‌باکس ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 880_000 },
      { sku: "XBX-US-25", name: "ایکس‌باکس ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_190_000, salePriceToman: 2_050_000 },
      { sku: "XBX-US-50", name: "ایکس‌باکس ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_350_000, salePriceToman: 3_920_000 },
      { sku: "XBX-EU-25", name: "ایکس‌باکس ۲۵ یورویی اروپا", regionCode: "EU", faceValue: 25, faceCurrency: "EUR", priceToman: 2_390_000 },
    ],
  },
  {
    slug: "apple-gift-card",
    name: "گیفت‌کارت اپل و آیتونز (Apple)",
    brandSlug: "apple",
    categorySlug: "digital-gift-cards",
    description: "شارژ اپل آیدی برای خرید از App Store، فضای iCloud+، Apple Music و پرداخت‌های درون‌برنامه‌ای iOS.",
    variants: [
      { sku: "APL-US-10", name: "اپل ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 905_000 },
      { sku: "APL-US-25", name: "اپل ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_250_000, salePriceToman: 2_120_000 },
      { sku: "APL-US-50", name: "اپل ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_480_000, salePriceToman: 4_190_000 },
      { sku: "APL-US-100", name: "اپل ۱۰۰ دلاری آمریکا", regionCode: "US", faceValue: 100, faceCurrency: "USD", priceToman: 8_950_000, salePriceToman: 8_290_000 },
    ],
  },
  {
    slug: "google-play-gift-card",
    name: "گیفت‌کارت گوگل‌پلی (Google Play)",
    brandSlug: "google-play",
    categorySlug: "digital-gift-cards",
    description: "خرید اپلیکیشن، بازی و اشتراک‌های اندرویدی از فروشگاه رسمی Google Play با تحویل فوری.",
    variants: [
      { sku: "GPL-US-10", name: "گوگل‌پلی ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 920_000 },
      { sku: "GPL-US-25", name: "گوگل‌پلی ۲۵ دلاری آمریکا", regionCode: "US", faceValue: 25, faceCurrency: "USD", priceToman: 2_280_000 },
      { sku: "GPL-US-50", name: "گوگل‌پلی ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_550_000, salePriceToman: 4_290_000 },
    ],
  },
  {
    slug: "razer-gold-gift-card",
    name: "گیفت‌کارت ریزر گلد (Razer Gold)",
    brandSlug: "razer-gold",
    categorySlug: "gaming-gift-cards",
    description: "شارژ پین رسمی Razer Gold گلوبال برای پابجی موبایل، ولورانت، فری‌فایر و صدها بازی آنلاین محبوب.",
    variants: [
      { sku: "RZR-GLB-10", name: "ریزر گلد ۱۰ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 10, faceCurrency: "USD", priceToman: 895_000 },
      { sku: "RZR-GLB-25", name: "ریزر گلد ۲۵ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 25, faceCurrency: "USD", priceToman: 2_230_000 },
      { sku: "RZR-GLB-50", name: "ریزر گلد ۵۰ دلاری گلوبال", regionCode: "GLOBAL", faceValue: 50, faceCurrency: "USD", priceToman: 4_420_000, salePriceToman: 4_190_000 },
    ],
  },
  {
    slug: "nintendo-eshop-gift-card",
    name: "گیفت‌کارت نینتندو (Nintendo eShop)",
    brandSlug: "nintendo",
    categorySlug: "gaming-gift-cards",
    description: "شارژ فروشگاه رسمی Nintendo Switch eShop برای خرید بازی‌های انحصاری و اشتراک Switch Online.",
    variants: [
      { sku: "NTD-US-10", name: "نینتندو ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 890_000 },
      { sku: "NTD-US-20", name: "نینتندو ۲۰ دلاری آمریکا", regionCode: "US", faceValue: 20, faceCurrency: "USD", priceToman: 1_780_000 },
      { sku: "NTD-US-50", name: "نینتندو ۵۰ دلاری آمریکا", regionCode: "US", faceValue: 50, faceCurrency: "USD", priceToman: 4_400_000, salePriceToman: 4_080_000 },
    ],
  },
  {
    slug: "spotify-gift-card",
    name: "گیفت‌کارت اسپاتیفای (Spotify)",
    brandSlug: "spotify",
    categorySlug: "music-streaming",
    description: "فعال‌سازی اشتراک رسمی Spotify Premium بدون تبلیغات با کیفیت صدای بالا.",
    variants: [
      { sku: "SPT-US-10", name: "اسپاتیفای ۱۰ دلاری آمریکا", regionCode: "US", faceValue: 10, faceCurrency: "USD", priceToman: 890_000 },
      { sku: "SPT-US-30", name: "اسپاتیفای ۳۰ دلاری آمریکا", regionCode: "US", faceValue: 30, faceCurrency: "USD", priceToman: 2_650_000, salePriceToman: 2_450_000 },
      { sku: "SPT-US-60", name: "اسپاتیفای ۶۰ دلاری آمریکا", regionCode: "US", faceValue: 60, faceCurrency: "USD", priceToman: 5_290_000, salePriceToman: 4_790_000 },
    ],
  },
];

/**
 * Operator-only sample catalog seeder for staging/test deployments.
 * Requires `--confirm-sample-catalog` so it can never be triggered accidentally.
 * Uses the real catalog domain services and writes complete audit entries.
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

    for (const sp of SAMPLE_PRODUCTS) {
      const existing = prodBySlug.get(sp.slug);
      let productId = existing?.id;
      if (!productId) {
        const res = await createProduct(adminCtx, {
          type: "GIFT_CARD",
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
          fulfillmentMethod: "AUTO_CODE",
          regionId: regionByCode.get(sv.regionCode),
          faceValue: sv.faceValue,
          faceCurrency: sv.faceCurrency,
          price: Number(tomanToRial(sv.priceToman)),
          ...(sv.salePriceToman ? { salePrice: Number(tomanToRial(sv.salePriceToman)) } : {}),
        });
        await setVariantStatus(adminCtx, vRes.id, "PUBLISHED", "Publish sample staging gift card variant");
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
