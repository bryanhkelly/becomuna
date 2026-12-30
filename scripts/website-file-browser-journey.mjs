import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';

/** A complete website: more pages than the studio writes, and a menu level. */
const syntheticWebsite = {
  format: 'website-templates-website/v1',
  id: 'harbor-complete',
  version: '1.0.0',
  name: 'Harbor Complete Website',
  notice: 'Program details and availability must be confirmed.',
  items: [
    { id: 'story', kind: 'article', title: 'By the water', summary: 'Ours.' },
    {
      id: 'tides',
      kind: 'article',
      title: 'Reading the tides',
      summary: 'A field guide.',
      body: ['Come at low water and bring boots.'],
    },
  ],
  pages: [
    { id: 'home', intent: 'home', title: 'Harbor learning', items: ['story'] },
    { id: 'library', intent: 'collection', title: 'Library', items: ['tides'] },
    { id: 'tides', intent: 'editorial', title: 'Tides', items: ['tides'] },
    { id: 'contact', intent: 'contact', title: 'Contact', items: ['story'] },
  ],
  nav: [{ id: 'library', children: [{ id: 'tides' }] }, { id: 'contact' }],
};
const syntheticBrand = {
  format: 'website-templates-brand/v1',
  id: 'harbor-complete-brand',
  version: '1.0.0',
  typography: 'formal-serif',
  colors: { ink: '#1f2933', canvas: '#ffffff', accent: '#0b6e4f' },
};

const file = (name, value) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(
    typeof value === 'string' ? value : JSON.stringify(value),
  ),
});

/**
 * Save a complete website from its files on the Website and brand page: a
 * wrong file is refused with the reason, the drawn website is previewed, and
 * the saved one reopens here rather than in the studio, which cannot hold it.
 */
export async function runWebsiteFileJourney({
  page,
  webUrl,
  destination,
  design,
  website = syntheticWebsite,
  brand = syntheticBrand,
}) {
  await page.goto(new URL(destination + '?source=file', webUrl).toString());
  const panel = page.getByRole('region', { name: 'Website file' }).or(
    page.locator('main').filter({
      has: page.getByRole('heading', { name: 'Website file', exact: true }),
    }),
  );
  await page
    .getByRole('heading', { name: 'Website file', exact: true })
    .waitFor();
  const websiteInput = page.locator('main input[type="file"]').nth(0);
  const brandInput = page.locator('main input[type="file"]').nth(1);
  const check = page.getByRole('button', { name: 'Check and preview' });
  const save = page.getByRole('button', {
    name: 'Save website revision',
    exact: true,
  });
  await brandInput.setInputFiles(file('brand.json', brand));
  await websiteInput.setInputFiles(file('website.json', brand));
  await check.click();
  await panel
    .first()
    .getByText(/Choose a website file/)
    .waitFor();
  assert.equal(await save.isDisabled(), true, 'An unread file is not saved');

  await websiteInput.setInputFiles(file('website.json', website));
  await page
    .getByRole('combobox', { name: /^Design/ })
    .selectOption({ label: design });
  await check.click();
  await page
    .getByText(`${website.name}: ${website.pages.length} pages.`)
    .waitFor();
  const drawn = page.frameLocator('main iframe').first();
  await drawn.locator('#site-page-home').waitFor();
  assert.equal(
    await drawn.locator('[id^="site-page-"][data-wt-intent]').count(),
    website.pages.length,
  );
  await save.click();
  await page.getByText('Website revision saved.').waitFor();
  await page.goto(new URL(destination, webUrl).toString());
  await page
    .getByRole('heading', { name: 'Website file', exact: true })
    .waitFor();
  await page
    .getByRole('button', { name: 'Create preview grant', exact: true })
    .waitFor();
  assert.equal(
    await page.getByRole('radio', { name: /^Atlas/ }).count(),
    0,
    'The studio does not open a website it cannot hold',
  );
}
