import crypto from 'node:crypto';
import { hashPassword } from './auth.js';
import { execute, initDatabase, persistDatabase, queryOne, slugifyBrand, type PlatformsMap } from './db.js';
import { recordSyncLog } from './syncEngine.js';

function makePlatforms(
  swiggy: 'synced' | 'pending' | 'failed',
  zomato: 'synced' | 'pending' | 'failed',
  uberEats: 'synced' | 'pending' | 'failed',
  doordash: 'synced' | 'pending' | 'failed',
  minutesAgo: number
): PlatformsMap {
  const ts = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const entry = (status: 'synced' | 'pending' | 'failed', label: string) => ({
    status,
    lastSyncedAt: status === 'synced' ? ts : null,
    lastError:
      status === 'failed'
        ? `Simulated ${label} webhook timeout (504). Retry to sync.`
        : null,
  });
  return {
    swiggy: entry(swiggy, 'Swiggy'),
    zomato: entry(zomato, 'Zomato'),
    uber_eats: entry(uberEats, 'Uber Eats'),
    doordash: entry(doordash, 'DoorDash'),
  };
}

export async function ensureDemoData(): Promise<void> {
  const existing = queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [
    'demo@menubase.app',
  ]);
  if (existing) return;

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword('demo1234');
  const now = new Date().toISOString();

  execute(
    `INSERT INTO users (id, email, password_hash, owner_name, kitchen_name, currency, plan_tier, auto_sync, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      'demo@menubase.app',
      passwordHash,
      'Aarav Mehta',
      "Diva's Kitchen",
      '₹',
      'growth',
      1,
      now,
      now,
    ],
    true
  );

  const bowlBrandId = crypto.randomUUID();
  const smashBrandId = crypto.randomUUID();

  execute(
    `INSERT INTO brands (id, user_id, name, slug, cuisine, prep_time_mins, is_active, color_accent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [bowlBrandId, userId, 'Bombay Bowl Co.', `${slugifyBrand('Bombay Bowl Co.')}-${bowlBrandId.slice(0, 6)}`, 'Modern Indian Bowls', 20, 1, '#0F766E', now, now],
    true
  );

  execute(
    `INSERT INTO brands (id, user_id, name, slug, cuisine, prep_time_mins, is_active, color_accent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [smashBrandId, userId, 'Night Owl Smash', `${slugifyBrand('Night Owl Smash')}-${smashBrandId.slice(0, 6)}`, 'Smash Burgers & Fries', 16, 1, '#B45309', now, now],
    true
  );

  const items = [
    // Bombay Bowl Co.
    {
      brandId: bowlBrandId,
      name: 'Charred Paneer Tikka Bowl',
      description: 'Smoky tandoori paneer over saffron basmati with pickled shallots, kachumber slaw, and mint-coriander crema.',
      price: 349,
      category: 'Bowls',
      image: '🍛',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 6),
    },
    {
      brandId: bowlBrandId,
      name: 'Butter Chicken Heritage Bowl',
      description: 'Slow-simmered charcoal chicken in velvety makhani gravy over jeera rice, finished with fenugreek butter.',
      price: 389,
      category: 'Bowls',
      image: '🍲',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'pending', 'synced', 14),
    },
    {
      brandId: bowlBrandId,
      name: 'Smoked Jackfruit Biryani',
      description: 'Tender young jackfruit layered with aged basmati, caramelized onions, rose water, and roasted cashews.',
      price: 329,
      category: 'Mains',
      image: '🥘',
      inStock: 0,
      platforms: makePlatforms('synced', 'failed', 'synced', 'pending', 28),
    },
    {
      brandId: bowlBrandId,
      name: 'Crispy Gunpowder Lotus Stem',
      description: 'Tossed crisp lotus chips dusted with house podi spice, curry leaf oil, and tangy tamarind glaze.',
      price: 249,
      category: 'Starters',
      image: '🥢',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 19),
    },
    {
      brandId: bowlBrandId,
      name: 'Truffle Garlic Naan Bites',
      description: 'Blistered butter naan cut warm for dipping, brushed with roasted garlic ghee and flaky sea salt.',
      price: 169,
      category: 'Sides',
      image: '🫓',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'failed', 35),
    },
    {
      brandId: bowlBrandId,
      name: 'Kokum Chilli Sparkler',
      description: 'Bright coastal kokum infusion with muddled lime, pink salt, and a crisp sparkling finish.',
      price: 139,
      category: 'Drinks',
      image: '🥤',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 11),
    },
    {
      brandId: bowlBrandId,
      name: 'Cardamom Filter Coffee Panna Cotta',
      description: 'Silky South Indian decoction cream set gently with green cardamom and jaggery crumble.',
      price: 219,
      category: 'Desserts',
      image: '🍮',
      inStock: 1,
      platforms: makePlatforms('pending', 'synced', 'synced', 'synced', 42),
    },
    {
      brandId: bowlBrandId,
      name: 'Malabar Pepper Mushroom Bowl',
      description: 'Seared oyster and button mushrooms glazed in cracked black pepper, curry leaves, and coconut rice.',
      price: 319,
      category: 'Bowls',
      image: '🍄',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 9),
    },

    // Night Owl Smash
    {
      brandId: smashBrandId,
      name: 'Double Classic Smash',
      description: 'Two lacy-edged beef patties, double American cheese, house dill pickles, minced onion, and pass sauce.',
      price: 399,
      category: 'Burgers',
      image: '🍔',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 4),
    },
    {
      brandId: smashBrandId,
      name: 'Truffle Shroom Melt',
      description: 'Crisp portobello smash patty, aged cheddar, caramelized thyme onions, and black pepper aioli on brioche.',
      price: 359,
      category: 'Burgers',
      image: '🧀',
      inStock: 1,
      platforms: makePlatforms('synced', 'pending', 'synced', 'synced', 18),
    },
    {
      brandId: smashBrandId,
      name: 'Nashville Hot Chicken Stack',
      description: 'Buttermilk fried thigh brushed in cayenne chili oil with cold slaw and bread-and-butter pickles.',
      price: 379,
      category: 'Burgers',
      image: '🌶️',
      inStock: 0,
      platforms: makePlatforms('failed', 'synced', 'synced', 'pending', 25),
    },
    {
      brandId: smashBrandId,
      name: 'Rosemary Sea Salt Fries',
      description: 'Skin-on shoestring potatoes double-fried golden and tossed with crisp rosemary and flaky salt.',
      price: 179,
      category: 'Sides',
      image: '🍟',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 7),
    },
    {
      brandId: smashBrandId,
      name: 'Salted Caramel Pretzel Shake',
      description: 'Thick vanilla bean custard spun with burnt caramel and topped with crushed salted pretzels.',
      price: 239,
      category: 'Drinks',
      image: '🥛',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'failed', 'synced', 31),
    },
    {
      brandId: smashBrandId,
      name: 'Brown Butter Skillet Cookie',
      description: 'Warm sea-salt dark chocolate chunk cookie baked to a soft center in single-serve foil.',
      price: 199,
      category: 'Desserts',
      image: '🍪',
      inStock: 1,
      platforms: makePlatforms('synced', 'synced', 'synced', 'synced', 12),
    },
  ];

  for (const item of items) {
    const id = crypto.randomUUID();
    execute(
      `INSERT INTO menu_items
        (id, user_id, brand_id, name, description, price, category, image, in_stock, platforms_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        item.brandId,
        item.name,
        item.description,
        item.price,
        item.category,
        item.image,
        item.inStock,
        JSON.stringify(item.platforms),
        now,
        now,
      ],
      true
    );

    // Seed realistic audit logs for notable items
    for (const platform of ['swiggy', 'zomato', 'uber_eats', 'doordash'] as const) {
      const state = item.platforms[platform];
      if (state.status !== 'synced' || platform === 'swiggy') {
        recordSyncLog({
          userId,
          brandId: item.brandId,
          menuItemId: id,
          itemName: item.name,
          platform,
          status: state.status,
          triggerSource: item.inStock ? 'item_updated' : 'stock_toggle',
          latencyMs: state.status === 'failed' ? 5004 : 112 + Math.floor(Math.random() * 140),
          message:
            state.status === 'failed'
              ? state.lastError || 'Simulated delivery partner timeout.'
              : state.status === 'pending'
                ? `Awaiting simulated ${platform.replace('_', ' ')} catalog acknowledgment.`
                : `Catalog state synchronized (${item.inStock ? 'in stock' : '86 / out of stock'}).`,
          payload: { simulated: true, inStock: Boolean(item.inStock), price: item.price },
          skipPersist: true,
        });
      }
    }
  }

  persistDatabase();
}

// Allow running standalone via `npm run seed`
const isDirectRun = process.argv[1]?.includes('seed');
if (isDirectRun) {
  initDatabase()
    .then(() => ensureDemoData())
    .then(() => {
      console.log('Seed complete. Demo account: demo@menubase.app / demo1234');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
