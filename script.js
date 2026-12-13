const officialHost = "sgfibra.com.br";

if (window.location.hostname === "gustavoomeloo011-prog.github.io" && window.location.pathname.startsWith("/sgfibra-site")) {
  const cleanPath = window.location.pathname.replace(/^\/sgfibra-site\/?/, "/");
  window.location.replace(`https://${officialHost}${cleanPath}${window.location.search}${window.location.hash}`);
}

const cookieConsentKey = "sgfibra_cookie_consent";

if (!localStorage.getItem(cookieConsentKey)) {
  const cookieBanner = document.createElement("section");
  cookieBanner.className = "cookie-consent";
  cookieBanner.setAttribute("aria-label", "Aviso de cookies");
  cookieBanner.innerHTML = `
    <div>
      <strong>Usamos cookies</strong>
      <span>Utilizamos cookies essenciais para melhorar sua navegação e manter o site funcionando corretamente.</span>
    </div>
    <button type="button">Aceitar</button>
  `;

  cookieBanner.querySelector("button").addEventListener("click", () => {
    localStorage.setItem(cookieConsentKey, "accepted");
    cookieBanner.classList.add("is-hidden");
    window.setTimeout(() => cookieBanner.remove(), 220);
  });

  document.body.appendChild(cookieBanner);
}

const menuToggle = document.querySelector(".menu-toggle");
const mainNav = document.querySelector(".main-nav");
const navFolders = document.querySelectorAll(".nav-folder");

if (menuToggle && mainNav) {
  const closeMenu = () => {
    mainNav.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menu");
    navFolders.forEach((folder) => {
      folder.removeAttribute("open");
    });
  };

  menuToggle.addEventListener("click", () => {
    const isOpen = mainNav.classList.toggle("is-open");
    menuToggle.setAttribute("aria-expanded", String(isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Fechar menu" : "Abrir menu");
  });

  mainNav.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      closeMenu();
    }
  });

  document.addEventListener("click", (event) => {
    if (!mainNav.contains(event.target) && !menuToggle.contains(event.target)) {
      closeMenu();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenu();
    }
  });
}

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const promoCountdown = document.querySelector(".promo-countdown");
const promoCountdownTitle = document.querySelector("#promo-countdown-title");
const promoCountdownTime = document.querySelector("#promo-countdown-time");
const promoCountdownNote = document.querySelector("#promo-countdown-note");

if (promoCountdown && promoCountdownTitle && promoCountdownTime && promoCountdownNote) {
  const formatTimer = (milliseconds) => {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
    const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return `${hours}:${minutes}:${seconds}`;
  };

  const nextTimeToday = (hour) => {
    const date = new Date();
    date.setHours(hour, 0, 0, 0);
    return date;
  };

  const updatePromoCountdown = () => {
    const now = new Date();
    const startsAt = nextTimeToday(8);
    const endsAt = nextTimeToday(21);
    const isActive = now >= startsAt && now < endsAt;
    const target = isActive ? endsAt : startsAt;

    if (!isActive && now >= endsAt) {
      target.setDate(target.getDate() + 1);
    }

    promoCountdown.classList.toggle("is-paused", !isActive);
    promoCountdownTitle.textContent = isActive ? "Planos promocionais ativos" : "Promoção volta às 08h";
    promoCountdownTime.textContent = formatTimer(target - now);
    promoCountdownTime.setAttribute("datetime", target.toISOString());
    promoCountdownNote.textContent = isActive
      ? "A promoção de hoje encerra às 21h."
      : "A contagem recomeça todos os dias às 08h.";
  };

  updatePromoCountdown();
  window.setInterval(updatePromoCountdown, 1000);
}

const hero = document.querySelector(".hero");

if (hero) {
  const now = Date.now();
  const decemberStart = Date.parse("2026-12-01T00:00:00-03:00");
  const januaryStart = Date.parse("2027-01-01T00:00:00-03:00");
  const christmas = now >= decemberStart && now < januaryStart;
  hero.classList.toggle("christmas", christmas);
  document.querySelector(".site-header .brand")?.classList.toggle("christmas", christmas);
}

if (hero && !prefersReducedMotion) {
  hero.addEventListener("pointermove", (event) => {
    const rect = hero.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    hero.style.setProperty("--hero-x", `${x.toFixed(1)}%`);
    hero.style.setProperty("--hero-y", `${y.toFixed(1)}%`);
  });
}

const emailSpotlightButton = document.querySelector(".email-spotlight button");

if (emailSpotlightButton) {
  const originalHint = emailSpotlightButton.querySelector("small")?.textContent || "Clique para copiar";

  emailSpotlightButton.addEventListener("click", async () => {
    const email = emailSpotlightButton.dataset.email || "sgfibra.contato@gmail.com";
    const hint = emailSpotlightButton.querySelector("small");

    try {
      await navigator.clipboard.writeText(email);
      emailSpotlightButton.classList.add("is-copied");
      if (hint) hint.textContent = "E-mail copiado";
    } catch {
      window.location.href = `mailto:${email}`;
    }

    window.setTimeout(() => {
      emailSpotlightButton.classList.remove("is-copied");
      if (hint) hint.textContent = originalHint;
    }, 1800);
  });
}

const revealItems = document.querySelectorAll(
  ".brand, .hero-content > *, .hero-card img, .trust-strip div, .section-heading, .coverage-content > *, .location-photo-card, .plans-page-hero > div > *, .plans-page-hero img, .no-ads-highlight, .tv-programming, .email-spotlight, .addons-grid .addon-card, .app-hero-content > *, .app-phone-card img, .app-feature-grid article, .faq-link-grid a, .faq-question-grid details, .install-copy, .install-steps li, .download-panel, .legal-hero > *, .legal-card"
);

revealItems.forEach((item, index) => {
  item.classList.add("reveal-item");

  if (index % 2) {
    item.classList.add("reveal-from-right");
  }

  item.style.transitionDelay = `${Math.min(index * 35, 220)}ms`;
});

if (prefersReducedMotion || !("IntersectionObserver" in window)) {
  revealItems.forEach((item) => {
    item.classList.add("is-visible");
  });
} else {
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    });
  }, {
    threshold:0.14
  });

  revealItems.forEach((item) => {
    revealObserver.observe(item);
  });
}
