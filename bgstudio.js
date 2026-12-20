// استوديو الكتالوج المحلي — إزالة خلفية ذكية + تحسين إضاءة + ظل استوديو + توسيط وقص تلقائي (100% بدون إنترنت)
(function () {
  const BACKDROPS = {
    white: { label: 'أبيض نقي', type: 'solid', color: '#FFFFFF' },
    warm: { label: 'استوديو دافئ', type: 'radial', inner: '#FFFFFF', outer: '#F2EEE6' },
    soft: { label: 'رمادي ناعم', type: 'radial', inner: '#FFFFFF', outer: '#E8EAED' },
    sage: { label: 'تدرج هادئ', type: 'radial', inner: '#FFFFFF', outer: '#E6EEEB' }
  };

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('تعذّر تحميل الصورة'));
      img.src = src;
    });
  }

  // قياس المسافة اللونية الإدراكية (Weighted RGB) لمطابقة الخلفية بدقة أفضل على الأجهزة المحمولة
  function colorDist(r1, g1, b1, r2, g2, b2) {
    const rm = (r1 + r2) * 0.5;
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return Math.sqrt(
      (2 + rm / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rm) / 256) * db * db
    );
  }

  // أخذ عينات من حواف وزوايا الصورة لتقدير لون الخلفية بدقة
  function sampleEdgeColors(data, w, h) {
    const samples = [];
    const step = Math.max(1, Math.floor(Math.min(w, h) / 28));
    const margin = Math.max(2, Math.floor(Math.min(w, h) * 0.015));

    const pushPx = (x, y) => {
      const i = (y * w + x) * 4;
      samples.push([data[i], data[i + 1], data[i + 2]]);
    };

    for (let x = margin; x < w - margin; x += step) {
      pushPx(x, margin);
      pushPx(x, h - 1 - margin);
    }
    for (let y = margin; y < h - margin; y += step) {
      pushPx(margin, y);
      pushPx(w - 1 - margin, y);
    }

    // تجميع الألوان المتشابهة في عناقيد وأخذ أكبر 3 ألوان مهيمنة للخلفية (يتعامل مع تدرج الإضاءة!)
    const clusters = [];
    for (const s of samples) {
      let matched = null;
      for (const c of clusters) {
        if (colorDist(s[0], s[1], s[2], c.r, c.g, c.b) < 46) {
          matched = c;
          break;
        }
      }
      if (matched) {
        const n = matched.count;
        matched.r = (matched.r * n + s[0]) / (n + 1);
        matched.g = (matched.g * n + s[1]) / (n + 1);
        matched.b = (matched.b * n + s[2]) / (n + 1);
        matched.count += 1;
      } else {
        clusters.push({ r: s[0], g: s[1], b: s[2], count: 1 });
      }
    }

    clusters.sort((a, b) => b.count - a.count);
    const total = samples.length || 1;
    // نحتفظ بالعناقيد التي تمثل 12% على الأقل من الحواف (حتى 4 ألوان)
    const dominant = clusters.filter((c) => c.count / total >= 0.12).slice(0, 4);
    return dominant.length > 0 ? dominant : clusters.slice(0, 1);
  }

  function minDistToClusters(r, g, b, clusters) {
    let best = Infinity;
    for (let k = 0; k < clusters.length; k++) {
      const c = clusters[k];
      const d = colorDist(r, g, b, c.r, c.g, c.b);
      if (d < best) best = d;
    }
    return best;
  }

  // إزالة الخلفية عبر Flood-Fill من جميع الحواف (يحمي تفاصيل المنتج الداخلية المطابقة للون الخلفية!)
  function computeForegroundMask(imgData, w, h, tolerance = 32, softness = 1.5) {
    const data = imgData.data;
    const clusters = sampleEdgeColors(data, w, h);

    // تحويل حساسية المستخدم (5-90) إلى عتبة مسافة لونية
    const hardThresh = 22 + tolerance * 2.15;
    const softBand = 16 + softness * 22;

    const totalPx = w * h;
    const visited = new Uint8Array(totalPx);
    const isBg = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);
    let head = 0;
    let tail = 0;

    const trySeed = (x, y) => {
      const p = y * w + x;
      if (visited[p]) return;
      const i = p * 4;
      const d = minDistToClusters(data[i], data[i + 1], data[i + 2], clusters);
      if (d <= hardThresh + softBand * 0.45) {
        visited[p] = 1;
        isBg[p] = 1;
        queue[tail++] = p;
      }
    };

    // بذور البداية من جميع أطراف الصورة الأربعة
    for (let x = 0; x < w; x++) {
      trySeed(x, 0);
      trySeed(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      trySeed(0, y);
      trySeed(w - 1, y);
    }

    // انتشار BFS للخلفية المتصلة فقط
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;

      const neighbors = [];
      if (x > 0) neighbors.push(p - 1);
      if (x < w - 1) neighbors.push(p + 1);
      if (y > 0) neighbors.push(p - w);
      if (y < h - 1) neighbors.push(p + w);

      for (let n = 0; n < neighbors.length; n++) {
        const np = neighbors[n];
        if (visited[np]) continue;
        visited[np] = 1;
        const ni = np * 4;
        const d = minDistToClusters(data[ni], data[ni + 1], data[ni + 2], clusters);
        if (d <= hardThresh) {
          isBg[np] = 1;
          queue[tail++] = np;
        }
      }
    }

    // حساب قناة الشفافية alpha مع تنعيم الحواف (Anti-halo feathering)
    const alpha = new Float32Array(totalPx);
    for (let p = 0; p < totalPx; p++) {
      if (isBg[p]) {
        alpha[p] = 0;
      } else {
        alpha[p] = 1;
      }
    }

    // تنعيم خفيف للحدود الفاصلة بين المنتج والخلفية فقط
    const passes = Math.max(0, Math.round(softness));
    if (passes > 0) {
      const temp = new Float32Array(totalPx);
      for (let pass = 0; pass < passes; pass++) {
        temp.set(alpha);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const p = y * w + x;
            // تنعيم البكسلات القريبة من الحافة فقط للحفاظ على حدة التفاصيل الداخلية
            const a = alpha[p];
            if (a === 1) {
              const sum =
                alpha[p - 1] + alpha[p + 1] + alpha[p - w] + alpha[p + w] +
                alpha[p - w - 1] + alpha[p - w + 1] + alpha[p + w - 1] + alpha[p + w + 1];
              if (sum < 7.99) {
                const i = p * 4;
                const d = minDistToClusters(data[i], data[i + 1], data[i + 2], clusters);
                const fade = Math.min(1, Math.max(0, (d - hardThresh * 0.6) / softBand));
                temp[p] = Math.min((a * 2 + sum) / 10, 0.25 + 0.75 * fade);
              }
            }
          }
        }
        alpha.set(temp);
      }
    }

    return alpha;
  }

  // تحسين الإضاءة والوضوح والتشبع بلطف لمظهر كتالوج احترافي
  function enhanceProductPixels(data, alpha, w, h) {
    let minL = 255;
    let maxL = 0;
    let sumL = 0;
    let count = 0;

    for (let p = 0; p < w * h; p += 2) {
      if (alpha[p] < 0.7) continue;
      const i = p * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
      sumL += lum;
      count++;
    }

    if (count < 50) return;
    const avgL = sumL / count;
    // رفع إضاءة الصور الداكنة قليلاً بدون حرق الإضاءات العالية
    const lift = avgL < 120 ? Math.min(20, (120 - avgL) * 0.35) : 0;
    const range = Math.max(80, maxL - minL);
    const contrast = range < 185 ? 1.09 : 1.04;
    const sat = 1.08;

    for (let p = 0; p < w * h; p++) {
      if (alpha[p] <= 0.01) continue;
      const i = p * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      // تباين + إضاءة لطيفة
      r = (r - 128) * contrast + 128 + lift;
      g = (g - 128) * contrast + 128 + lift;
      b = (b - 128) * contrast + 128 + lift;

      // تشبع لوني خفيف
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * sat;
      g = l + (g - l) * sat;
      b = l + (b - l) * sat;

      data[i] = Math.min(255, Math.max(0, Math.round(r)));
      data[i + 1] = Math.min(255, Math.max(0, Math.round(g)));
      data[i + 2] = Math.min(255, Math.max(0, Math.round(b)));
    }
  }

  // إيجاد مربع حدود المنتج لقص الفراغات وتوسيطه بشكل أنيق
  function findBoundingBox(alpha, w, h) {
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (alpha[y * w + x] > 0.28) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) {
      return { x: 0, y: 0, w, h, valid: false };
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    // تجنب القص إذا كان المتبقي صغيراً جداً (صورة غير مناسبة)
    if ((bw * bh) / (w * h) < 0.03) {
      return { x: 0, y: 0, w, h, valid: false };
    }
    return { x: minX, y: minY, w: bw, h: bh, valid: true };
  }

  async function processImageToCatalogue(srcDataUrl, options = {}) {
    const opts = {
      tolerance: 32,
      softness: 1.5,
      backdrop: 'warm',
      shadow: true,
      autoCrop: true,
      enhance: true,
      outWidth: 960,
      outHeight: 720,
      quality: 0.88,
      ...options
    };

    const img = await loadImage(srcDataUrl);

    // حجم معالجة مثالي للسرعة العالية على الآيباد (أقل من نصف ثانية)
    const maxProc = 640;
    let pw = img.width;
    let ph = img.height;
    if (pw > maxProc || ph > maxProc) {
      if (pw >= ph) {
        ph = Math.round((ph * maxProc) / pw);
        pw = maxProc;
      } else {
        pw = Math.round((pw * maxProc) / ph);
        ph = maxProc;
      }
    }

    const work = document.createElement('canvas');
    work.width = pw;
    work.height = ph;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    wctx.drawImage(img, 0, 0, pw, ph);

    const imgData = wctx.getImageData(0, 0, pw, ph);
    const alpha = computeForegroundMask(imgData, pw, ph, opts.tolerance, opts.softness);

    if (opts.enhance) {
      enhanceProductPixels(imgData.data, alpha, pw, ph);
    }

    // تطبيق قناة الشفافية على المنتج
    for (let p = 0; p < pw * ph; p++) {
      imgData.data[p * 4 + 3] = Math.round(alpha[p] * 255);
    }
    wctx.putImageData(imgData, 0, 0);

    const bbox = opts.autoCrop ? findBoundingBox(alpha, pw, ph) : { x: 0, y: 0, w: pw, h: ph, valid: true };

    // رسم المنتج النهائي على كانفاس كتالوج بنسبة 4:3
    const out = document.createElement('canvas');
    out.width = opts.outWidth;
    out.height = opts.outHeight;
    const octx = out.getContext('2d');

    // رسم الخلفية الاستوديوية
    const bd = BACKDROPS[opts.backdrop] || BACKDROPS.warm;
    if (bd.type === 'solid') {
      octx.fillStyle = bd.color;
      octx.fillRect(0, 0, out.width, out.height);
    } else {
      const grad = octx.createRadialGradient(
        out.width * 0.5, out.height * 0.40, out.width * 0.08,
        out.width * 0.5, out.height * 0.5, out.width * 0.68
      );
      grad.addColorStop(0, bd.inner);
      grad.addColorStop(1, bd.outer);
      octx.fillStyle = grad;
      octx.fillRect(0, 0, out.width, out.height);
    }

    // حساب الحجم والتوسيط مع هامش مريح (12%)
    const padX = out.width * 0.11;
    const padY = out.height * 0.10;
    const availW = out.width - padX * 2;
    const availH = out.height - padY * 2;
    const scale = Math.min(availW / bbox.w, availH / bbox.h);
    const drawW = bbox.w * scale;
    const drawH = bbox.h * scale;
    const drawX = (out.width - drawW) / 2;
    const drawY = (out.height - drawH) / 2;

    // ظل استوديو ناعم وطبيعي أسفل المنتج
    if (opts.shadow) {
      octx.save();
      octx.filter = 'blur(14px)';
      octx.fillStyle = 'rgba(24, 24, 27, 0.16)';
      octx.beginPath();
      octx.ellipse(
        out.width * 0.5,
        drawY + drawH - drawH * 0.015,
        Math.max(40, drawW * 0.36),
        Math.max(10, drawH * 0.045),
        0, 0, Math.PI * 2
      );
      octx.fill();
      octx.restore();

      // ظل محيطي خفيف خلف المنتج نفسه
      octx.save();
      octx.shadowColor = 'rgba(24, 24, 27, 0.14)';
      octx.shadowBlur = 24;
      octx.shadowOffsetX = 0;
      octx.shadowOffsetY = 12;
      octx.drawImage(work, bbox.x, bbox.y, bbox.w, bbox.h, drawX, drawY, drawW, drawH);
      octx.restore();
    } else {
      octx.drawImage(work, bbox.x, bbox.y, bbox.w, bbox.h, drawX, drawY, drawW, drawH);
    }

    return out.toDataURL('image/jpeg', opts.quality);
  }

  window.BgStudio = {
    BACKDROPS,
    processImageToCatalogue
  };
})();
