// محرك التخزين المحلي بدون إنترنت (IndexedDB) — فيلد ديسك B2B للتابلت (عربي / شيكل إسرائيلي ₪ / ضريبة قيمة مضافة 18%)
(function () {
  const DB_NAME = 'fielddesk_b2b_ar_db';
  const DB_VERSION = 1;
  const STORES = ['categories', 'products', 'buyers', 'orders', 'settings', 'draft'];

  let dbInstance = null;

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        STORES.forEach((name) => {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = (e) => {
        dbInstance = e.target.result;
        resolve(dbInstance);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function get(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function put(storeName, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value);
      req.onsuccess = () => resolve(value);
      req.onerror = () => reject(req.error);
    });
  }

  async function del(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearStore(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  // ضغط الصور تلقائياً لتخزين مئات الصور بسرعة وكفاءة على التابلت.
  function compressImage(file, maxEdge = 960, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('تعذّرت قراءة ملف الصورة'));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة'));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxEdge || height > maxEdge) {
            if (width >= height) {
              height = Math.round((height * maxEdge) / width);
              width = maxEdge;
            } else {
              width = Math.round((width * maxEdge) / height);
              height = maxEdge;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // رسومات SVG نظيفة لعرض المنتجات التجريبية بدون إنترنت.
  function makeArt(bg, accent, shapeSvg) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
      <defs>
        <radialGradient id="g" cx="50%" cy="38%" r="70%">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="${bg}" stop-opacity="1"/>
        </radialGradient>
        <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="18" stdDeviation="16" flood-color="#18181B" flood-opacity="0.14"/>
        </filter>
      </defs>
      <rect width="640" height="480" fill="url(#g)"/>
      <ellipse cx="320" cy="392" rx="135" ry="18" fill="${accent}" opacity="0.16"/>
      <g filter="url(#s)">${shapeSvg}</g>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const DEFAULT_SETTINGS = {
    id: 'store',
    storeName: 'فيلد ديسك للتجارة بالجملة',
    sellerName: 'محمد علي',
    phone: '+972 50-234-8910',
    email: 'orders@fielddesk.co.il',
    address: 'شارع الاستقلال 42، حيفا',
    taxId: '516234891',
    currencySymbol: '₪',
    currencyCode: 'ILS',
    taxRate: 18,
    orderPrefix: 'PO',
    nextOrderSeq: 1003,
    terms: 'الأسعار المعروضة لا تشمل ضريبة القيمة المضافة (مع"م) وتُضاف بنسبة 18% في الإجمالي. الدفع خلال 30 يوماً من تاريخ تأكيد الطلب، وتبقى البضاعة ملكاً للبائع حتى سداد كامل المبلغ.'
  };

  function buildSampleData() {
    const now = Date.now();
    const categories = [
      { id: 'cat_apparel', name: 'ملابس', color: '#145345', order: 0 },
      { id: 'cat_home', name: 'المنزل والمعيشة', color: '#B45309', order: 1 },
      { id: 'cat_drink', name: 'أواني الشرب', color: '#1D4ED8', order: 2 },
      { id: 'cat_acc', name: 'إكسسوارات', color: '#7C3AED', order: 3 }
    ];

    const products = [
      {
        id: 'prod_tee',
        name: 'تيشيرت قطن عضوي ثقيل',
        sku: 'APP-101',
        categoryId: 'cat_apparel',
        price: 42.00,
        unit: 'قطعة',
        notes: 'قطن عضوي ممشط بوزن 240 جم. معالج ضد الانكماش وجاهز للعرض في المتاجر.',
        imageDataUrl: makeArt('#E8EEE9', '#145345',
          `<path d="M225 118l55-24h80l55 24 62 72-46 38-33-34v166H242V194l-33 34-46-38 62-72z" fill="#1F4E43"/>
           <path d="M280 94c10 20 70 20 80 0" fill="none" stroke="#13332C" stroke-width="6"/>
           <path d="M242 194l36-22M398 194l-36-22" stroke="#2B6759" stroke-width="4" opacity="0.5"/>`
        ),
        hasVariants: true,
        variants: [
          { id: 'v_tee_s', label: 'أخضر غابات / S', sku: 'APP-101-FS', price: null },
          { id: 'v_tee_m', label: 'أخضر غابات / M', sku: 'APP-101-FM', price: null },
          { id: 'v_tee_l', label: 'أخضر غابات / L', sku: 'APP-101-FL', price: null },
          { id: 'v_tee_xl', label: 'أخضر غابات / XL', sku: 'APP-101-FXL', price: null }
        ],
        createdAt: now - 500000,
        updatedAt: now - 500000
      },
      {
        id: 'prod_hoodie',
        name: 'هودي فليس ناعم مبطّن',
        sku: 'APP-204',
        categoryId: 'cat_apparel',
        price: 98.00,
        unit: 'قطعة',
        notes: 'فليس داخلي ناعم بوزن 380 جم مع قبعة مبطّنة مزدوجة.',
        imageDataUrl: makeArt('#EFECE6', '#44403C',
          `<path d="M235 128c0-32 38-52 85-52s85 20 85 52l58 68-42 36-31-32v162H250V200l-31 32-42-36 58-68z" fill="#D6CEC2"/>
           <path d="M275 118c0-20 20-34 45-34s45 14 45 34c0 16-20 26-45 26s-45-10-45-26z" fill="#BEB4A4"/>
           <rect x="278" y="256" width="84" height="54" rx="14" fill="#C9C0B2"/>
           <line x1="306" y1="142" x2="306" y2="196" stroke="#78716C" stroke-width="4" stroke-linecap="round"/>
           <line x1="334" y1="142" x2="334" y2="196" stroke="#78716C" stroke-width="4" stroke-linecap="round"/>`
        ),
        hasVariants: true,
        variants: [
          { id: 'v_hd_s', label: 'رملي / S', sku: 'APP-204-SS', price: null },
          { id: 'v_hd_m', label: 'رملي / M', sku: 'APP-204-SM', price: null },
          { id: 'v_hd_l', label: 'رملي / L', sku: 'APP-204-SL', price: null }
        ],
        createdAt: now - 450000,
        updatedAt: now - 450000
      },
      {
        id: 'prod_mug',
        name: 'طقم أكواب قهوة حجرية',
        sku: 'DRK-042',
        categoryId: 'cat_drink',
        price: 120.00,
        unit: 'صندوق (6 قطع)',
        notes: 'خزف مقاوم لغسالة الصحون، مغلف في صندوق كرافت واقٍ (6 أكواب).',
        imageDataUrl: makeArt('#E9EFF7', '#1D4ED8',
          `<path d="M235 168h146v142c0 34-28 58-73 58s-73-24-73-58V168z" fill="#2E547A"/>
           <path d="M381 196h34c26 0 42 18 42 44s-16 48-42 48h-34" fill="none" stroke="#2E547A" stroke-width="22" stroke-linecap="round"/>
           <ellipse cx="308" cy="168" rx="73" ry="18" fill="#46739F"/>
           <ellipse cx="308" cy="168" rx="58" ry="11" fill="#1F3B57"/>`
        ),
        hasVariants: true,
        variants: [
          { id: 'v_mg_blue', label: 'أزرق كوبالت', sku: 'DRK-042-BL', price: null },
          { id: 'v_mg_oat', label: 'بيج شوفان', sku: 'DRK-042-OA', price: null }
        ],
        createdAt: now - 400000,
        updatedAt: now - 400000
      },
      {
        id: 'prod_tumbler',
        name: 'كوب حراري للسفر 500 مل',
        sku: 'DRK-118',
        categoryId: 'cat_drink',
        price: 45.00,
        unit: 'قطعة',
        notes: 'ستانلس ستيل مزدوج الجدار. يحفظ الحرارة 8 ساعات والبرودة 16 ساعة.',
        imageDataUrl: makeArt('#EBF1F0', '#0F766E',
          `<rect x="256" y="132" width="128" height="236" rx="18" fill="#1F2937"/>
           <rect x="248" y="106" width="144" height="34" rx="10" fill="#111827"/>
           <rect x="256" y="132" width="38" height="236" rx="12" fill="#374151" opacity="0.45"/>
           <rect x="296" y="96" width="48" height="12" rx="5" fill="#4B5563"/>`
        ),
        hasVariants: false,
        variants: [],
        createdAt: now - 350000,
        updatedAt: now - 350000
      },
      {
        id: 'prod_candle',
        name: 'شمعة صويا بالأرز والتين',
        sku: 'HOM-301',
        categoryId: 'cat_home',
        price: 168.00,
        unit: 'كرتون (4 قطع)',
        notes: 'مدة اشتعال 45 ساعة، عبوة زجاجية كهرمانية بغطاء نحاسي.',
        imageDataUrl: makeArt('#F6EEE3', '#B45309',
          `<rect x="240" y="176" width="160" height="190" rx="16" fill="#9A5B25"/>
           <rect x="240" y="176" width="44" height="190" rx="12" fill="#BC7839" opacity="0.5"/>
           <rect x="262" y="232" width="116" height="82" rx="4" fill="#FBF8F3"/>
           <line x1="282" y1="260" x2="358" y2="260" stroke="#18181B" stroke-width="5" stroke-linecap="round"/>
           <line x1="296" y1="282" x2="344" y2="282" stroke="#78716C" stroke-width="4" stroke-linecap="round"/>
           <rect x="234" y="148" width="172" height="32" rx="8" fill="#C9A257"/>`
        ),
        hasVariants: false,
        variants: [],
        createdAt: now - 300000,
        updatedAt: now - 300000
      },
      {
        id: 'prod_throw',
        name: 'مفرش طاولة كتان منسوج',
        sku: 'HOM-412',
        categoryId: 'cat_home',
        price: 68.00,
        unit: 'قطعة',
        notes: 'كتان أوروبي مغسول 100%، مقاس 45 × 200 سم.',
        imageDataUrl: makeArt('#F3ECE4', '#9A3412',
          `<rect x="210" y="160" width="220" height="176" rx="14" fill="#D4B59E"/>
           <rect x="210" y="218" width="220" height="24" fill="#B88B6A" opacity="0.5"/>
           <rect x="210" y="268" width="220" height="16" fill="#B88B6A" opacity="0.35"/>
           <path d="M226 336v26M252 336v26M278 336v26M304 336v26M330 336v26M356 336v26M382 336v26M408 336v26" stroke="#A67B5B" stroke-width="5" stroke-linecap="round"/>`
        ),
        hasVariants: false,
        variants: [],
        createdAt: now - 250000,
        updatedAt: now - 250000
      },
      {
        id: 'prod_tote',
        name: 'حقيبة تسوق قماش مشمّع',
        sku: 'ACC-055',
        categoryId: 'cat_acc',
        price: 58.00,
        unit: 'قطعة',
        notes: 'قماش مشمع مقاوم للماء 16 أونصة مع مقابض جلدية متينة.',
        imageDataUrl: makeArt('#EFEBF6', '#6D28D9',
          `<path d="M266 172v-28c0-32 24-56 54-56s54 24 54 56v28" fill="none" stroke="#5B3A29" stroke-width="14" stroke-linecap="round"/>
           <path d="M214 166h212l16 196H198l16-196z" fill="#5D5A6E"/>
           <rect x="282" y="220" width="76" height="68" rx="6" fill="#494659" opacity="0.7"/>`
        ),
        hasVariants: true,
        variants: [
          { id: 'v_tt_slate', label: 'رمادي أردوازي', sku: 'ACC-055-SL', price: null },
          { id: 'v_tt_olive', label: 'زيتوني', sku: 'ACC-055-OL', price: null }
        ],
        createdAt: now - 200000,
        updatedAt: now - 200000
      },
      {
        id: 'prod_cap',
        name: 'قبعة قطنية كلاسيكية',
        sku: 'ACC-089',
        categoryId: 'cat_acc',
        price: 192.00,
        unit: 'عبوة (6 قطع)',
        notes: 'قطن تويل مريح مع إبزيم نحاسي قابل للتعديل.',
        imageDataUrl: makeArt('#F1ECE9', '#3F3F46',
          `<path d="M206 266c0-66 48-114 114-114s114 48 114 114v18H206v-18z" fill="#2F3B36"/>
           <path d="M180 278c0-10 42-22 140-22s148 14 148 26c0 14-60 28-148 28s-140-16-140-32z" fill="#1F2824"/>
           <circle cx="320" cy="148" r="10" fill="#1F2824"/>`
        ),
        hasVariants: false,
        variants: [],
        createdAt: now - 150000,
        updatedAt: now - 150000
      }
    ];

    const buyers = [
      {
        id: 'buyer_northside',
        company: 'متجر الشمال للتجارة',
        contactName: 'سارة حداد',
        phone: '+972 52-401-2280',
        email: 'sara@northstore.co.il',
        address: 'شارع بولس السادس 18، الناصرة',
        taxId: '309449012',
        notes: 'تفضل التوصيل صباح يوم الجمعة. أكثر المنتجات مبيعاً: الملابس وأواني الشرب.',
        createdAt: now - 900000,
        updatedAt: now - 900000
      },
      {
        id: 'buyer_oak',
        company: 'بيت السنديان للديكور',
        contactName: 'عمر خطيب',
        phone: '+972 54-778-9043',
        email: 'buying@oakhome.co.il',
        address: 'شارع الجبل 14، حيفا',
        taxId: '515883210',
        notes: 'متجر مستلزمات منزلية. يطلب عادة كراتين موسمية.',
        createdAt: now - 800000,
        updatedAt: now - 800000
      }
    ];

    // حساب دقيق لضريبة القيمة المضافة الإسرائيلية 18%
    const o1Sub = 24 * 42 + 18 * 42 + 6 * 120; // 1008 + 756 + 720 = 2484.00
    const o1Disc = +(o1Sub * 0.05).toFixed(2); // 124.20
    const o1After = +(o1Sub - o1Disc).toFixed(2); // 2359.80
    const o1Tax = +(o1After * 0.18).toFixed(2); // 424.76
    const o1Total = +(o1After + o1Tax).toFixed(2); // 2784.56

    const o2Sub = 8 * 168 + 12 * 68; // 1344 + 816 = 2160.00
    const o2Tax = +(o2Sub * 0.18).toFixed(2); // 388.80
    const o2Total = +(o2Sub + o2Tax).toFixed(2); // 2548.80

    const orders = [
      {
        id: 'ord_1001',
        orderNumber: 'PO-1001',
        buyerId: 'buyer_northside',
        buyerSnapshot: { ...buyers[0] },
        items: [
          { productId: 'prod_tee', variantId: 'v_tee_m', name: 'تيشيرت قطن عضوي ثقيل', variantLabel: 'أخضر غابات / M', sku: 'APP-101-FM', unit: 'قطعة', unitPrice: 42.00, qty: 24 },
          { productId: 'prod_tee', variantId: 'v_tee_l', name: 'تيشيرت قطن عضوي ثقيل', variantLabel: 'أخضر غابات / L', sku: 'APP-101-FL', unit: 'قطعة', unitPrice: 42.00, qty: 18 },
          { productId: 'prod_mug', variantId: 'v_mg_blue', name: 'طقم أكواب قهوة حجرية', variantLabel: 'أزرق كوبالت', sku: 'DRK-042-BL', unit: 'صندوق (6 قطع)', unitPrice: 120.00, qty: 6 }
        ],
        subtotal: o1Sub,
        discountType: 'percent',
        discountValue: 5,
        discountAmount: o1Disc,
        taxRate: 18,
        taxAmount: o1Tax,
        total: o1Total,
        notes: 'إرفاق بطاقات العرض مع صناديق الأكواب.',
        status: 'Confirmed',
        createdAt: now - 86400000 * 6,
        updatedAt: now - 86400000 * 5
      },
      {
        id: 'ord_1002',
        orderNumber: 'PO-1002',
        buyerId: 'buyer_oak',
        buyerSnapshot: { ...buyers[1] },
        items: [
          { productId: 'prod_candle', variantId: null, name: 'شمعة صويا بالأرز والتين', variantLabel: '', sku: 'HOM-301', unit: 'كرتون (4 قطع)', unitPrice: 168.00, qty: 8 },
          { productId: 'prod_throw', variantId: null, name: 'مفرش طاولة كتان منسوج', variantLabel: '', sku: 'HOM-412', unit: 'قطعة', unitPrice: 68.00, qty: 12 }
        ],
        subtotal: o2Sub,
        discountType: 'fixed',
        discountValue: 0,
        discountAmount: 0,
        taxRate: 18,
        taxAmount: o2Tax,
        total: o2Total,
        notes: 'تغليف الشموع بشكل عمودي.',
        status: 'Delivered',
        createdAt: now - 86400000 * 2,
        updatedAt: now - 86400000 * 1
      }
    ];

    return { categories, products, buyers, orders, settings: DEFAULT_SETTINGS };
  }

  async function seedIfEmpty() {
    const existingSettings = await get('settings', 'store');
    if (existingSettings) return false;
    const seed = buildSampleData();
    for (const c of seed.categories) await put('categories', c);
    for (const p of seed.products) await put('products', p);
    for (const b of seed.buyers) await put('buyers', b);
    for (const o of seed.orders) await put('orders', o);
    await put('settings', seed.settings);
    await put('draft', {
      id: 'active',
      buyerId: seed.buyers[0].id,
      items: [],
      discountType: 'percent',
      discountValue: 0,
      notes: ''
    });
    return true;
  }

  async function resetToSample() {
    for (const s of STORES) await clearStore(s);
    const seed = buildSampleData();
    for (const c of seed.categories) await put('categories', c);
    for (const p of seed.products) await put('products', p);
    for (const b of seed.buyers) await put('buyers', b);
    for (const o of seed.orders) await put('orders', o);
    await put('settings', seed.settings);
    await put('draft', {
      id: 'active',
      buyerId: seed.buyers[0].id,
      items: [],
      discountType: 'percent',
      discountValue: 0,
      notes: ''
    });
  }

  async function clearAllData() {
    for (const s of STORES) await clearStore(s);
    await put('settings', { ...DEFAULT_SETTINGS, nextOrderSeq: 1001 });
    await put('draft', {
      id: 'active',
      buyerId: null,
      items: [],
      discountType: 'percent',
      discountValue: 0,
      notes: ''
    });
  }

  async function exportBackup() {
    const payload = {
      app: 'FieldDesk',
      version: 2,
      locale: 'ar-IL',
      exportedAt: new Date().toISOString(),
      categories: await getAll('categories'),
      products: await getAll('products'),
      buyers: await getAll('buyers'),
      orders: await getAll('orders'),
      settings: (await get('settings', 'store')) || DEFAULT_SETTINGS,
      draft: await get('draft', 'active')
    };
    return JSON.stringify(payload, null, 2);
  }

  async function importBackup(jsonText) {
    const data = JSON.parse(jsonText);
    if (!data || !Array.isArray(data.products) || !Array.isArray(data.categories)) {
      throw new Error('هذا الملف ليس نسخة احتياطية صالحة من فيلد ديسك.');
    }
    for (const s of STORES) await clearStore(s);
    for (const c of data.categories) await put('categories', c);
    for (const p of data.products) await put('products', p);
    for (const b of (data.buyers || [])) await put('buyers', b);
    for (const o of (data.orders || [])) await put('orders', o);
    await put('settings', { ...DEFAULT_SETTINGS, ...(data.settings || {}), id: 'store' });
    await put('draft', data.draft || { id: 'active', buyerId: null, items: [], discountType: 'percent', discountValue: 0, notes: '' });
  }

  window.StoreDB = {
    uid,
    openDB,
    getAll,
    get,
    put,
    del,
    compressImage,
    seedIfEmpty,
    resetToSample,
    clearAllData,
    exportBackup,
    importBackup,
    DEFAULT_SETTINGS
  };
})();
