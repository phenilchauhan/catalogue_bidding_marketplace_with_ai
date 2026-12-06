import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Clean
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of ['product_embeddings','order_items','orders','cart_items','bids','products','categories','users']) {
      await conn.query(`DELETE FROM ${t}`);
      await conn.query(`ALTER TABLE ${t} AUTO_INCREMENT = 1`);
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    // Users
    const hash = await bcrypt.hash('password123', 10);
    const users = [
      { name: 'Admin Seller', email: 'admin@example.com', role: 'admin', phone: '+91 90000 00001', address: '12 Market Road, Ahmedabad, Gujarat 380001' },
      { name: 'Buyer One', email: 'buyer1@example.com', role: 'buyer', phone: '+91 90000 00002', address: '45 Lake View Apartments, Ahmedabad, Gujarat 380015' },
      { name: 'Buyer Two', email: 'buyer2@example.com', role: 'buyer', phone: '+91 90000 00003', address: '8 River Side Society, Surat, Gujarat 395007' },
    ];
    const userIds: number[] = [];
    for (const u of users) {
      const [r] = await conn.query('INSERT INTO users (name,email,password_hash,role,phone,address) VALUES (?,?,?,?,?,?)', [u.name, u.email, hash, u.role, u.phone, u.address]) as any;
      userIds.push(r.insertId);
    }
    const adminId = userIds[0]!; const buyer1 = userIds[1]!; const buyer2 = userIds[2]!;

    // Categories
    const cats = [
      { name: 'Furniture', slug: 'furniture' },
      { name: 'Electronics', slug: 'electronics' },
      { name: 'Fashion', slug: 'fashion' },
      { name: 'Home & Kitchen', slug: 'home-kitchen' },
      { name: 'Sports', slug: 'sports' },
      { name: 'Mobile', slug: 'mobile' },
    ];
    const catIds: Record<string, number> = {};
    for (const c of cats) {
      const [r] = await conn.query('INSERT INTO categories (name,slug) VALUES (?,?)', [c.name, c.slug]) as any;
      catIds[c.slug] = r.insertId;
    }

    const img = (seed: number) => `https://picsum.photos/seed/${seed}/600/400`;

    type ProductSeed = {
      seller_id: number; category: string; title: string; description: string;
      specs?: any; tags?: string[]; image_url: string; listing_type: 'fixed'|'auction';
      price_cents?: number; starting_price_cents?: number; reserve_price_cents?: number;
      min_increment_cents?: number; starts_at?: string; ends_at?: string; stock?: number;
      buyNow?: number;
    };

    const now = new Date();
    const mins = (m: number) => new Date(now.getTime() + m * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    const hours = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString().slice(0, 19).replace('T', ' ');

    const products: ProductSeed[] = [];
    // Fixed price items
    const fixed = [
      ['Furniture','Oak Dining Table','Solid oak dining table seats 6', 4500000, ['oak','table','dining']],
      ['Furniture','Leather Sofa','3-seater genuine leather sofa', 7800000, ['leather','sofa','living']],
      ['Furniture','Bookshelf','Tall wooden bookshelf', 1200000, ['wood','bookshelf']],
      ['Electronics','Wireless Headphones','Noise cancelling over-ear', 899900, ['headphones','audio','wireless']],
      ['Electronics','4K Monitor','27 inch 4K IPS monitor', 3299900, ['monitor','4k','display']],
      ['Electronics','Smart Watch','Fitness smartwatch', 1599900, ['watch','fitness','smart']],
      ['Electronics','Mechanical Keyboard','RGB mechanical keyboard', 699900, ['keyboard','mechanical','rgb']],
      ['Fashion','Denim Jacket','Classic blue denim jacket', 249900, ['denim','jacket','casual']],
      ['Fashion','Running Shoes','Lightweight running shoes', 399900, ['shoes','running','sport']],
      ['Fashion','Silk Saree','Handwoven silk saree', 1299900, ['saree','silk','traditional']],
      ['Home & Kitchen','Air Fryer','5L digital air fryer', 499900, ['airfryer','kitchen','cooking']],
      ['Home & Kitchen','Coffee Maker','Drip coffee machine', 299900, ['coffee','maker','appliance']],
      ['Home & Kitchen','Blender','High speed blender', 199900, ['blender','kitchen']],
      ['Sports','Yoga Mat','Premium non-slip yoga mat', 129900, ['yoga','mat','fitness']],
      ['Sports','Cricket Bat','English willow cricket bat', 899900, ['cricket','bat','sports']],
      ['Sports','Dumbbell Set','Adjustable dumbbell set 20kg', 349900, ['dumbbell','gym','weights']],
    ];
    let seed = 1;
    for (const [cat, title, desc, price, tags] of fixed) {
      products.push({
        seller_id: adminId, category: cat as string, title: title as string, description: desc as string,
        tags: tags as string[], image_url: img(seed++), listing_type: 'fixed', price_cents: Math.round((price as number) / 100), stock: 5,
      });
    }

    // Auctions
    const auctions = [
      ['Furniture','Vintage Armchair','Mid-century modern armchair', 500000, 800000, 50000, 120, ['vintage','armchair','retro']],
      ['Electronics','Gaming Laptop','High-end gaming laptop RTX', 4500000, 6000000, 100000, 8, ['laptop','gaming','rtx']],
      ['Fashion','Designer Handbag','Limited edition designer handbag', 2000000, 3500000, 100000, 10, ['handbag','designer','luxury']],
      ['Home & Kitchen','Antique Vase','19th century porcelain vase', 300000, 500000, 25000, 6, ['antique','vase','porcelain']],
      ['Sports','Signed Cricket Bat','Bat signed by legend', 1000000, 1500000, 50000, 15, ['cricket','signed','collectible']],
      ['Electronics','Smartphone','Flagship smartphone 256GB', 3500000, 4500000, 100000, 90, ['smartphone','mobile','flagship']],
      ['Furniture','Dining Set','6-piece dining set teak', 1500000, 2500000, 100000, 180, ['dining','teak','set']],
      ['Fashion','Leather Jacket','Genuine leather biker jacket', 400000, 700000, 25000, 12, ['leather','jacket','biker']],
      ['Home & Kitchen','Robot Vacuum','Smart robot vacuum cleaner', 800000, 1200000, 50000, 240, ['robot','vacuum','smart']],
      ['Sports','Treadmill','Foldable home treadmill', 1200000, 1800000, 100000, 300, ['treadmill','fitness','home']],
      ['Electronics','Tablet','10 inch tablet 128GB', 1800000, 2500000, 50000, 45, ['tablet','portable']],
      ['Furniture','Coffee Table','Glass top coffee table', 600000, 900000, 25000, 75, ['coffee','table','glass']],
      ['Fashion','Watch','Luxury automatic watch', 5000000, 7000000, 200000, 20, ['watch','luxury','automatic']],
      ['Sports','Bicycle','Mountain bike 21 speed', 900000, 1300000, 50000, 150, ['bicycle','mountain','bike']],
    ];
    for (const [cat, title, desc, start, reserve, incr, endMin, tags] of auctions) {
      products.push({
        seller_id: adminId, category: cat as string, title: title as string, description: desc as string,
        tags: tags as string[], image_url: img(seed++), listing_type: 'auction',
        starting_price_cents: Math.round((start as number) / 100), reserve_price_cents: Math.round((reserve as number) / 100),
        min_increment_cents: Math.round((incr as number) / 100), starts_at: mins(0), ends_at: hours(Math.max(24 * 30, endMin as number)),
        stock: 1, buyNow: Math.round((reserve as number) / 100 * 1.5),
      });
    }

    // Auction with buy-now: set price_cents too for some
    for (let i = 0; i < products.length; i++) {
      const p = products[i]!;
      if (p.listing_type === 'auction' && i % 3 === 0) {
        p.price_cents = p.buyNow;
      }
    }

    for (const p of products) {
      const catId = catIds[p.category.toLowerCase().replace(/ & /g, '-').replace(/ /g, '-')];
      // map category name to slug-ish
      let slug = p.category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      // fix home-kitchen
      if (slug === 'home-kitchen') slug = 'home-kitchen';
      const cid = catIds[slug];
      const specs = p.specs ? JSON.stringify(p.specs) : null;
      const tags = p.tags ? JSON.stringify(p.tags) : null;
      const startsAt = p.starts_at ?? mins(0);
      const endsAt = p.ends_at ?? hours(24);
      await conn.query(
        `INSERT INTO products (seller_id,category_id,title,description,specs,tags,image_url,listing_type,price_cents,starting_price_cents,reserve_price_cents,min_increment_cents,current_bid_cents,bid_count,starts_at,ends_at,original_ends_at,status,stock)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [p.seller_id, cid, p.title, p.description, specs, tags, p.image_url, p.listing_type,
         p.price_cents ?? null, p.starting_price_cents ?? null, p.reserve_price_cents ?? null, p.min_increment_cents ?? null,
         p.listing_type === 'auction' ? p.starting_price_cents : null, 0, startsAt, endsAt, endsAt, 'active', p.stock ?? 1]
      );
    }

    // Galaxy S26 FE (added with proper paise price: 7900000 = ₹79,000)
    const galaxyDesc = 'Key specifications\nFeature\tDetails\nDisplay\t6.7-inch Dynamic AMOLED 2X\nRefresh rate\t120Hz\nResolution\tFull HD+\nProcessor\tExynos 2500 (3nm)\nRAM\t8GB\nStorage\t256GB\nRear camera\t50MP + 12MP + 8MP\nFront camera\t12MP\nBattery\t4,900mAh\nCharging\t45W wired, 15W wireless\nOperating system\tAndroid 17, One UI 9\nProtection\tIP68\nWeight\t193g';
    await conn.query(
      `INSERT INTO products (seller_id,category_id,title,description,specs,tags,image_url,listing_type,price_cents,starting_price_cents,reserve_price_cents,min_increment_cents,current_bid_cents,bid_count,starts_at,ends_at,original_ends_at,status,stock)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [adminId, catIds['mobile'], 'Galaxy S26 FE', galaxyDesc, null, JSON.stringify(['galaxy']), 'https://rukminim1.flixcart.com/image/1536/1536/xif0q/mobile/c/i/q/-original-imahr9zvytbvk8zy.jpeg?q=90', 'fixed', 79000, null, null, null, null, 0, mins(0), hours(24), hours(24), 'active', 5]
    );

    await conn.commit();
    console.log(`[seed] users=${users.length} categories=${cats.length} products=${products.length + 1}`);
    console.log('[seed] admin: admin@example.com / password123');
    console.log('[seed] buyers: buyer1@example.com, buyer2@example.com / password123');
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((err) => { console.error('[seed] failed:', err); process.exit(1); });