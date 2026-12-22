/* Onyx Systems — motion layer for the systems dashboard.
   Everything here is transform/opacity only so it stays smooth on a phone. */

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(selector));

/* --------------------------------------------------------------- count up */

function countUp(el: HTMLElement): void {
  const target = Number(el.dataset.count ?? 0);
  if (!Number.isFinite(target) || reduce) {
    el.textContent = target.toLocaleString('en-US');
    return;
  }
  const start = performance.now();
  const dur = 1100;
  const from = 0;
  const step = (now: number): void => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const value = Math.round(from + (target - from) * eased);
    el.textContent = value.toLocaleString('en-US');
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------------------------------------------------------------- reveals */

const reveal = (el: HTMLElement): void => {
  el.classList.add('in');
  $$('[data-count]', el).forEach(countUp);
  $$<HTMLElement>('[data-fill]', el).forEach((bar) => {
    bar.style.width = `${bar.dataset.fill}%`;
  });
  $$<HTMLElement>('[data-h]', el).forEach((bar) => {
    bar.style.height = `${bar.dataset.h}%`;
  });
  $$<SVGCircleElement>('circle.val', el).forEach((ring) => {
    const pct = Number(ring.dataset.pct ?? 0);
    const circumference = 264;
    ring.style.strokeDashoffset = String(circumference - (circumference * pct) / 100);
  });
};

if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target as HTMLElement;
        const siblings = Array.from(el.parentElement?.children ?? []).filter((node) => node.classList.contains('rv'));
        const index = Math.max(0, siblings.indexOf(el));
        el.style.transitionDelay = `${Math.min(index * 70, 420)}ms`;
        reveal(el);
        io.unobserve(el);
      });
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  $$('.rv').forEach((el) => io.observe(el));
} else {
  $$('.rv').forEach(reveal);
}
$$('[data-count]').forEach((el) => {
  if (!el.closest('.rv')) countUp(el);
});
// safety net: anything the observer has not reached yet (short pages, print,
// headless captures) still lands, just later than the scroll reveal
window.setTimeout(() => {
  $$('.rv:not(.in)').forEach(reveal);
}, 1200);

/* ------------------------------------------------------------------ stage */

const stage = $('.sys-stage');
if (stage && !reduce) {
  const layers = $$('[data-depth]', stage);
  let raf = 0;
  let tx = 0;
  let ty = 0;
  let cx = 0;
  let cy = 0;
  const render = (): void => {
    cx += (tx - cx) * 0.12;
    cy += (ty - cy) * 0.12;
    layers.forEach((layer) => {
      const depth = Number(layer.dataset.depth ?? 0);
      layer.style.transform = `translate3d(${(cx * depth).toFixed(2)}px, ${(cy * depth).toFixed(2)}px, 0)`;
    });
    if (Math.abs(tx - cx) > 0.2 || Math.abs(ty - cy) > 0.2) raf = requestAnimationFrame(render);
    else raf = 0;
  };
  stage.addEventListener('pointermove', (event) => {
    const rect = (stage as HTMLElement).getBoundingClientRect();
    tx = ((event.clientX - rect.left) / rect.width - 0.5) * 26;
    ty = ((event.clientY - rect.top) / rect.height - 0.5) * 20;
    if (!raf) raf = requestAnimationFrame(render);
  });
  stage.addEventListener('pointerleave', () => {
    tx = 0;
    ty = 0;
    if (!raf) raf = requestAnimationFrame(render);
  });
}

/* ------------------------------------------------------------------- tilt */

if (!reduce) {
  $$<HTMLElement>('.tile-card').forEach((card) => {
    let frame = 0;
    const move = (event: PointerEvent): void => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = card.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width;
        const py = (event.clientY - rect.top) / rect.height;
        card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
        card.style.transform = `perspective(900px) rotateX(${((0.5 - py) * 4).toFixed(2)}deg) rotateY(${((px - 0.5) * 5).toFixed(2)}deg) translateY(-2px)`;
      });
    };
    card.addEventListener('pointermove', move);
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}

/* ----------------------------------------------------------------- ripple */

$$<HTMLElement>('.sys-btn').forEach((btn) => {
  btn.addEventListener('pointerdown', (event) => {
    if (reduce) return;
    const rect = btn.getBoundingClientRect();
    const dot = document.createElement('span');
    const size = Math.max(rect.width, rect.height);
    dot.className = 'rip';
    dot.style.width = `${size}px`;
    dot.style.height = `${size}px`;
    dot.style.left = `${event.clientX - rect.left - size / 2}px`;
    dot.style.top = `${event.clientY - rect.top - size / 2}px`;
    btn.appendChild(dot);
    window.setTimeout(() => dot.remove(), 620);
  });
});

/* -------------------------------------------------------------- particles */

const canvas = document.getElementById('sysParticles') as HTMLCanvasElement | null;
if (canvas && !reduce) {
  const ctx = canvas.getContext('2d');
  if (ctx) {
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const dots: Array<{ x: number; y: number; r: number; vx: number; vy: number; a: number }> = [];
    const resize = (): void => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const seed = (): void => {
      dots.length = 0;
      const count = Math.min(70, Math.round(w / 26));
      for (let i = 0; i < count; i += 1) {
        dots.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 1.6 + 0.4,
          vx: (Math.random() - 0.5) * 0.18,
          vy: -Math.random() * 0.22 - 0.05,
          a: Math.random() * 0.4 + 0.12,
        });
      }
    };
    const draw = (): void => {
      ctx.clearRect(0, 0, w, h);
      for (const dot of dots) {
        dot.x += dot.vx;
        dot.y += dot.vy;
        if (dot.y < -10) {
          dot.y = h + 10;
          dot.x = Math.random() * w;
        }
        if (dot.x < -10) dot.x = w + 10;
        if (dot.x > w + 10) dot.x = -10;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(140, 175, 255, ${dot.a})`;
        ctx.fill();
      }
      requestAnimationFrame(draw);
    };
    resize();
    seed();
    requestAnimationFrame(draw);
    window.addEventListener('resize', () => {
      resize();
      seed();
    });
  }
}

/* ------------------------------------------------------- page transitions */

$$<HTMLAnchorElement>('a[data-nav]').forEach((link) => {
  link.addEventListener('click', (event) => {
    if (reduce || event.metaKey || event.ctrlKey) return;
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    event.preventDefault();
    document.body.style.transition = 'opacity .28s ease, transform .28s ease';
    document.body.style.opacity = '0';
    document.body.style.transform = 'translateY(8px)';
    window.setTimeout(() => {
      window.location.href = href;
    }, 200);
  });
});

export {};
