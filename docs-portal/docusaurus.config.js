// Arcus Service Desk documentation portal (DOC-08).
// Customer-facing: never name the engine underneath in any page built here.
// The pages come from ../docs/delivery/guides (the DOC-02 guides), so the
// guides have one home and the portal never holds a second copy of "current".
// See docs/delivery/DOC-08-docs-portal.md for versioning and Arabic.
const fs = require('fs');
const path = require('path');

// Until the first release is cut (versions.json exists), the guides on main
// are the only version. After that, main is "Next" with an unreleased banner.
const released = fs.existsSync(path.join(__dirname, 'versions.json'));

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'Arcus Service Desk documentation',
  tagline: 'Guides for agents, administrators and portal users',
  url: process.env.DOCS_URL || 'https://docs.example.com',
  baseUrl: process.env.DOCS_BASE_URL || '/',
  favicon: undefined,
  onBrokenLinks: 'throw',
  markdown: {
    // Plain .md files are CommonMark, not MDX, so the guides need no changes.
    format: 'detect',
    hooks: { onBrokenMarkdownLinks: 'throw' },
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'ar'],
    localeConfigs: {
      en: { label: 'English', direction: 'ltr', htmlLang: 'en' },
      ar: { label: 'العربية', direction: 'rtl', htmlLang: 'ar' },
    },
  },
  presets: [
    [
      'classic',
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: {
          path: '../docs/delivery/guides',
          routeBasePath: '/',
          sidebarPath: './sidebars.js',
          // Released versions are listed in versions.json; "current" is the
          // next release, built from main.
          versions: {
            current: released
              ? { label: 'Next', banner: 'unreleased' }
              : { label: 'Pre-release', banner: 'none' },
          },
        },
        blog: false,
        pages: false,
        theme: {},
      }),
    ],
  ],
  // DOC-03: the API reference and integration guides, read in place from
  // ../docs/api (one copy, like the guides). Served at /api; English only
  // (the Arabic site shows them in English). Not versioned per release: the
  // API is versioned in its path (/v1) under docs/api/deprecation-policy.md.
  plugins: [
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'api',
        path: '../docs/api',
        routeBasePath: 'api',
        sidebarPath: './sidebars-api.js',
      },
    ],
  ],
  themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    ({
      navbar: {
        title: 'Arcus Service Desk',
        items: [
          { type: 'docSidebar', sidebarId: 'guides', label: 'Guides', position: 'left' },
          { type: 'docSidebar', sidebarId: 'api', docsPluginId: 'api', label: 'API', position: 'left' },
          { type: 'docsVersionDropdown', position: 'right' },
          { type: 'localeDropdown', position: 'right' },
        ],
      },
      footer: {
        style: 'dark',
        copyright: `© ${new Date().getFullYear()} Intertec`,
      },
      colorMode: { respectPrefersColorScheme: true },
    }),
};

module.exports = config;
