/**
 * feedConfig.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Default feed configuration, typography presets, the ready-to-use template
 * library, and the helpers that normalise stored config / Instagram data.
 *
 * Extracted from app/routes/app._index.jsx: ~570 lines of static data and pure
 * functions that had no reason to live inside a React route module. Nothing
 * here touches the network, the database, or React — it is safe to import from
 * either the server or the browser.
 */


// ─────────────────────────────────────────────────────────────────────────────
// DEFAULT CONFIG & PRESETS
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_CONFIG = {
  appliedTemplateId: "grid-profile",
  instagramHandle: "",
  aiCommentModeration: false,
  appSetup: { mainExt: false, sectionExt: false },
  postFeed: {
    header: true,
    metrics: true,
    load: false,
    carousel: false,
    layoutMode: "grid",
    marqueeSpeed: 32,
    autoplay: true,
    modalSound: false,
    modalNavigation: true,
    heading: "Welcome To @account",
    subheading: "Follow our journey · Fresh drops & store updates every week",
    typography: {
      heading: { size: 18, weight: "800", color: "#111827" },
      subheading: { size: 12, weight: "500", color: "#6b7280" },
    },
    alignment: "left",
    desktopColumns: 4,
    mobileColumns: 2,
    desktopLimit: 8,
    mobileLimit: 4,
    gap: 8,
    aspectRatio: "1/1",
    removeWatermark: false,
    showInstagramIcon: true,
    showFollowButton: true,
    followButtonPosition: "header",
    hiddenPostIds: [],
    paddingTop: 16,
    paddingBottom: 16,
    mediaTypeFilter: "all",
    sortBy: "latest",
    shoppablePins: true,
  },
  taggedProducts: {},
  stories: {
    enable: false,
    promoEnable: true,
    promoLabel: "Get 10% Off",
    promoDesc: "Take a screenshot of a product you wish to buy and tag us on Instagram for a 10% discount code!",
    showLabels: false,
    carousel: true,
    autoplay: true,
    alignment: "center",
    showHeader: true,
    heading: "SHOP OUR INSTAGRAM",
    subheading: "Tag us @account to get featured in our gallery!",
    typography: {
      heading: { size: 28, weight: "800", color: "#000" },
      subheading: { size: 14, weight: "400", color: "#666" },
    },
    animateImages: false,
    activeRing: false,
    pulseRing: false,
    ringColor: "#e1306c",
    showNavigation: true,
    paddingTop: 24,
    paddingBottom: 24,
    openPopup: true,
    removeWatermark: false,
    showFollowButton: false,
    mediaTypeFilter: "images",
    sortBy: "latest",
  },
};

export const FEED_TYPOGRAPHY_PRESETS = [
  {
    name: "Modern Shoppable",
    desc: "Default bold look with shop instructions.",
    textHeading: "SHOP OUR INSTAGRAM",
    textSubheading: "Click on any post to shop the look instantly.",
    heading: { size: 24, weight: "800", color: "#1a1a1a" },
    subheading: { size: 14, weight: "500", color: "#4b5563" },
  },
  {
    name: "Social Proof",
    desc: "Clean customer showcase and lifestyle focus.",
    textHeading: "AS SEEN ON SOCIAL",
    textSubheading: "See how our community styles their favorite pieces.",
    heading: { size: 24, weight: "800", color: "#111827" },
    subheading: { size: 13, weight: "400", color: "#6b7280" },
  },
  {
    name: "Community Feed",
    desc: "Encouraging tagging and sharing.",
    textHeading: "JOIN THE COMMUNITY",
    textSubheading: "Tag us on Instagram to be featured on our page!",
    heading: { size: 22, weight: "800", color: "#0f172a" },
    subheading: { size: 13, weight: "500", color: "#475569" },
  },
  {
    name: "Minimalist Style",
    desc: "Subtle headings for clean design aesthetics.",
    textHeading: "Insta Gallery",
    textSubheading: "Curated moments from our daily feed.",
    heading: { size: 18, weight: "600", color: "#374151" },
    subheading: { size: 12, weight: "400", color: "#9ca3af" },
  },
  {
    name: "Luxury Lookbook",
    desc: "Sophisticated editorial serif vibe.",
    textHeading: "THE LOOKBOOK",
    textSubheading: "A visual journal of modern luxury and craftsmanship.",
    heading: { size: 28, weight: "800", color: "#000000" },
    subheading: { size: 15, weight: "400", color: "#1f2937" },
  },
  {
    name: "Vibrant Brand",
    desc: "Vivid Instagram-themed pink highlights.",
    textHeading: "FOLLOW US ON INSTAGRAM",
    textSubheading: "Get daily inspiration, updates, and behind-the-scenes access.",
    heading: { size: 24, weight: "800", color: "#e1306c" },
    subheading: { size: 13, weight: "500", color: "#c13584" },
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// SSR & HYDRATION HELPER FUNCTIONS
// ─────────────────────────────────────────────────────────────────────────────
export function getMergedConfig(rawConfig) {
  let loadedConfig = null;
  if (rawConfig) {
    try {
      loadedConfig = typeof rawConfig === "string" ? JSON.parse(rawConfig) : rawConfig;
    } catch {
      // Malformed stored JSON: fall through to the defaults below.
    }
  }
  return {
    ...DEFAULT_CONFIG,
    ...loadedConfig,
    postFeed: {
      ...DEFAULT_CONFIG.postFeed,
      ...(loadedConfig?.postFeed || {}),
      typography: {
        ...DEFAULT_CONFIG.postFeed.typography,
        ...(loadedConfig?.postFeed?.typography || {}),
        heading: {
          ...DEFAULT_CONFIG.postFeed.typography.heading,
          ...(loadedConfig?.postFeed?.typography?.heading || {}),
        },
        subheading: {
          ...DEFAULT_CONFIG.postFeed.typography.subheading,
          ...(loadedConfig?.postFeed?.typography?.subheading || {}),
        },
      },
    },
    stories: {
      ...DEFAULT_CONFIG.stories,
      ...(loadedConfig?.stories || {}),
      typography: {
        ...DEFAULT_CONFIG.stories.typography,
        ...(loadedConfig?.stories?.typography || {}),
        heading: {
          ...DEFAULT_CONFIG.stories.typography.heading,
          ...(loadedConfig?.stories?.typography?.heading || {}),
        },
        subheading: {
          ...DEFAULT_CONFIG.stories.typography.subheading,
          ...(loadedConfig?.stories?.typography?.subheading || {}),
        },
      },
    },
  };
}

export function getInitialInstaData(rawInsta) {
  if (!rawInsta) return null;
  try {
    return typeof rawInsta === "string" ? JSON.parse(rawInsta) : rawInsta;
  } catch (e) {
    return null;
  }
}

export const isPresetMatch = (currentConfigSection, preset) => {
  if (!currentConfigSection || !currentConfigSection.typography) return false;
  const typo = currentConfigSection.typography;
  const checkColor = (c1, c2) => String(c1 || "").trim().toLowerCase() === String(c2 || "").trim().toLowerCase();
  return (
    String(currentConfigSection.heading || "").trim() === String(preset.textHeading || "").trim() &&
    String(currentConfigSection.subheading || "").trim() === String(preset.textSubheading || "").trim() &&
    Number(typo.heading.size) === Number(preset.heading.size) &&
    String(typo.heading.weight) === String(preset.heading.weight) &&
    checkColor(typo.heading.color, preset.heading.color) &&
    Number(typo.subheading.size) === Number(preset.subheading.size) &&
    String(typo.subheading.weight) === String(preset.subheading.weight) &&
    checkColor(typo.subheading.color, preset.subheading.color)
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// READY-TO-USE DESIGN TEMPLATES LIBRARY
// ─────────────────────────────────────────────────────────────────────────────
export const MOCK_THUMBS = [
  "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=300&h=300&fit=crop",
  "https://images.unsplash.com/photo-1556760544-74068565f05c?w=300&h=300&fit=crop",
  "https://images.unsplash.com/photo-1512290900672-1f48ba635c40?w=300&h=300&fit=crop",
  "https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=300&h=300&fit=crop",
  "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=300&h=300&fit=crop",
  "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=300&h=300&fit=crop",
];

export const FEED_TEMPLATES = [
  // ── Tier 1: Clean Essentials ───────────────────────────────────────────────
  {
    id: "grid-layout",
    name: "Grid layout",
    desc: "Symmetrical clean grid with uniform rows and columns.",
    type: "grid",
    config: {
      postFeed: {
        layoutMode: "grid",
        carousel: false,
        header: true,
        heading: "Shop Our Instagram",
        subheading: "Click on any photo to instantly shop the look",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 4,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },
  {
    id: "slider-layout",
    name: "Slider layout",
    desc: "Smooth sliding carousel with modern navigation arrows.",
    type: "carousel",
    config: {
      postFeed: {
        layoutMode: "carousel",
        carousel: true,
        header: true,
        heading: "Swipe Through Our Feed",
        subheading: "Scroll through our newest community posts & tagged looks",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 6,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },
  {
    id: "highlight-eurus",
    name: "Highlight Eurus layout",
    desc: "1 large hero post on the left with 4 square tiles on the right.",
    type: "highlight",
    config: {
      postFeed: {
        layoutMode: "highlight",
        carousel: false,
        header: true,
        heading: "Shop The Highlights",
        subheading: "Hand-picked favorites and top trending styles this week",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 5,
        mobileLimit: 5,
        gap: 6,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },

  // ── Tier 2: Profile Header Designs ─────────────────────────────────────────
  {
    id: "grid-profile",
    name: "Grid with profile layout",
    desc: "Profile header banner paired with a clean symmetrical grid.",
    type: "grid",
    config: {
      postFeed: {
        layoutMode: "grid",
        carousel: false,
        header: true,
        heading: "Welcome To @account",
        subheading: "Follow our journey · Fresh drops & store updates every week",
        alignment: "left",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 4,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "header",
      },
      stories: { enable: false },
    },
  },
  {
    id: "slider-profile",
    name: "Slider with profile layout",
    desc: "Profile header banner paired with an auto-sliding carousel.",
    type: "carousel",
    config: {
      postFeed: {
        layoutMode: "carousel",
        carousel: true,
        header: true,
        heading: "Connect With @account",
        subheading: "Join our community · Swipe through our daily moments",
        alignment: "left",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 6,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "header",
      },
      stories: { enable: false },
    },
  },
  {
    id: "highlight-profile",
    name: "Highlight with profile layout",
    desc: "Instagram profile header banner with 2x2 highlight grid.",
    type: "highlight",
    config: {
      postFeed: {
        layoutMode: "highlight",
        carousel: false,
        header: true,
        heading: "Follow @account",
        subheading: "Official Instagram · Discover our weekly featured story",
        alignment: "left",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 5,
        mobileLimit: 5,
        gap: 6,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "header",
      },
      stories: { enable: false },
    },
  },

  // ── Tier 3: Full Feature Layouts with Stories ──────────────────────────────
  {
    id: "grid-full",
    name: "Grid layout with full features",
    desc: "Circular story highlights with complete shoppable grid & product tags.",
    type: "grid",
    config: {
      postFeed: {
        layoutMode: "grid",
        carousel: false,
        header: true,
        heading: "As Seen On Social",
        subheading: "Browse our highlights & shop complete customer styles",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 4,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: {
        enable: true,
        promoEnable: true,
        promoLabel: "New Drop",
        activeRing: true,
        ringColor: "#833ab4",
        showLabels: false,
      },
    },
  },
  {
    id: "slider-full",
    name: "Slider layout with full features",
    desc: "Story highlights circles on top with horizontal carousel slider below.",
    type: "carousel",
    config: {
      postFeed: {
        layoutMode: "carousel",
        carousel: true,
        header: true,
        heading: "Explore Stories & Looks",
        subheading: "Watch daily highlights and swipe through customer favorites",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 6,
        gap: 8,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "videos",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: {
        enable: true,
        promoEnable: true,
        promoLabel: "10% Off",
        activeRing: true,
        ringColor: "#e1306c",
        showLabels: false,
      },
    },
  },
  {
    id: "highlight-full",
    name: "Highlight layout with full features",
    desc: "Story highlights bar, 2x2 highlight grid, hover metrics & follow button.",
    type: "highlight",
    config: {
      postFeed: {
        layoutMode: "highlight",
        carousel: false,
        header: true,
        heading: "Featured Stories & Highlights",
        subheading: "Tap highlights above to explore deals, reviews & new arrivals",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 5,
        mobileLimit: 5,
        gap: 6,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "videos",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: {
        enable: true,
        promoEnable: true,
        promoLabel: "Special Offer",
        activeRing: true,
        ringColor: "#e1306c",
        showLabels: false,
      },
    },
  },

  // ── Tier 4: Trending & Creative Formats ────────────────────────────────────
  {
    id: "reels-wall",
    name: "Reels video wall layout",
    desc: "9:16 vertical video reel showcase with auto-looping clips.",
    type: "reels",
    config: {
      postFeed: {
        layoutMode: "reels",
        carousel: true,
        header: true,
        heading: "Watch Our Reels",
        subheading: "Click any reel to watch with sound and shop featured items",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 4,
        gap: 8,
        aspectRatio: "9/16",
        metrics: true,
        mediaTypeFilter: "videos",
        autoplay: true,
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },
  {
    id: "masonry-lookbook",
    name: "Masonry Lookbook layout",
    desc: "Dynamic Pinterest-style staggered waterfall columns.",
    type: "masonry",
    config: {
      postFeed: {
        layoutMode: "masonry",
        carousel: false,
        header: true,
        heading: "Our Visual Lookbook",
        subheading: "Get inspired by community aesthetics, fit checks & styling ideas",
        alignment: "center",
        desktopColumns: 4,
        mobileColumns: 2,
        desktopLimit: 8,
        mobileLimit: 4,
        gap: 8,
        aspectRatio: "auto",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: true,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },
  {
    id: "marquee-ticker",
    name: "Marquee ticker layout",
    desc: "Continuous infinite auto-scrolling social ticker ribbon.",
    type: "marquee",
    config: {
      postFeed: {
        layoutMode: "marquee",
        carousel: false,
        header: true,
        heading: "Live From Instagram",
        subheading: "Real-time feed streaming directly from our social feed",
        alignment: "center",
        desktopColumns: 6,
        mobileColumns: 3,
        desktopLimit: 12,
        mobileLimit: 6,
        gap: 8,
        marqueeSpeed: 30,
        aspectRatio: "1/1",
        metrics: true,
        mediaTypeFilter: "all",
        showFollowButton: false,
        followButtonPosition: "bottom",
      },
      stories: { enable: false },
    },
  },
];
