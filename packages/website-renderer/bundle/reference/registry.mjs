import { readFileSync, readdirSync, existsSync, lstatSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { loadMediaLibrary } from './media.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function walkJsonFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Registry symlink is not allowed: ' + full);
    if (entry.isDirectory()) out.push(...walkJsonFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

function addDefinition(map, key, value, label) {
  if (map.has(key)) throw new Error(`Duplicate ${label}: ${key}`);
  map.set(key, value);
}

export function loadReferenceRegistry(root = ROOT) {
  const manifestPath = join(root, 'registry', 'manifest.json');
  const manifest = readJson(manifestPath);
  const index = {
    format: manifest.format,
    contractVersion: manifest.contractVersion,
    packs: new Map(),
    brands: new Map(),
    websites: new Map(),
    compositions: new Map(),
    components: new Map(),
  };

  for (const packPath of walkJsonFiles(join(root, 'templates'))) {
    if (!packPath.endsWith('pack.json')) continue;
    const pack = readJson(packPath);
    assertId(pack, 'pack');
    addDefinition(index.packs, pack.id, { ...pack, path: packPath }, 'pack');
  }
  for (const file of walkJsonFiles(join(root, 'brands', 'presets'))) {
    const brand = readJson(file);
    assertId(brand, 'brand');
    addDefinition(index.brands, brand.id, brand, 'brand');
  }
  for (const file of walkJsonFiles(join(root, 'fixtures', 'canonical'))) {
    const site = readJson(file);
    assertId(site, 'website');
    addDefinition(index.websites, site.id, site, 'website');
  }
  const componentRegistryPath = join(root, 'components', 'registry.json');
  if (existsSync(componentRegistryPath)) {
    const registry = readJson(componentRegistryPath);
    for (const def of registry.components ?? []) {
      addDefinition(index.components, `${def.component}/${def.variant}`, def, 'component variant');
    }
  }

  const compositionsDir = join(root, 'compositions');
  if (existsSync(compositionsDir)) {
    for (const file of walkJsonFiles(compositionsDir)) {
      const composition = readJson(file);
      if (!composition?.id) continue;
      assertId(composition, 'composition');
      addDefinition(index.compositions, composition.id, composition, 'composition');
    }
  }

  const assetPath = join(root, 'assets', 'inventory.json');
  if (existsSync(assetPath) && (lstatSync(join(root,'assets')).isSymbolicLink() || lstatSync(assetPath).isSymbolicLink())) throw new Error('Asset inventory symlink rejected');
  const mediaLibrary = loadMediaLibrary(root, existsSync(assetPath) ? readJson(assetPath) : null);
  return {
    manifest,
    mediaLibrary,
    index,
    listPacks: () => [...index.packs.values()].sort((a, b) => a.id.localeCompare(b.id)),
    listBrands: () => [...index.brands.values()].sort((a, b) => a.id.localeCompare(b.id)),
    listWebsites: () => [...index.websites.values()].sort((a, b) => a.id.localeCompare(b.id)),
    listCompositions: () => [...index.compositions.values()].filter((c) => c.regions).sort((a, b) => a.id.localeCompare(b.id)),
    getPack: (id) => requireDef(index.packs, id, 'pack'),
    getBrand: (id) => requireDef(index.brands, id, 'brand'),
    getWebsite: (id) => requireDef(index.websites, id, 'website'),
    getComposition: (id) => {
      const c = index.compositions.get(id);
      if (!c) throw new Error('Unknown composition: ' + id);
      return c;
    },
  };
}

function assertId(obj, label) {
  if (!obj?.id || typeof obj.id !== 'string') throw new Error('Invalid ' + label + ' id');
}

function requireDef(map, id, label) {
  const v = map.get(id);
  if (!v) throw new Error(`Unknown ${label}: ${id}`);
  return v;
}

export function discoverMatrix(registry) {
  const rows = [];
  for (const pack of registry.listPacks()) {
    for (const website of registry.listWebsites()) {
      for (const brand of registry.listBrands()) {
        for (const page of website.pages ?? []) {
          const compositionId = page.compositionId ?? pack.patterns?.[page.intent];
          rows.push({
            packId: pack.id,
            websiteId: website.id,
            brandId: brand.id,
            pageId: page.id,
            intent: page.intent,
            compositionId: compositionId ?? null,
            compatible: Boolean(registry.index.compositions.get(compositionId)?.regions?.length),
          });
        }
      }
    }
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reg = loadReferenceRegistry();
  console.log(
    JSON.stringify(
      {
        packs: reg.listPacks().map((p) => p.id),
        brands: reg.listBrands().map((b) => b.id),
        websites: reg.listWebsites().map((w) => w.id),
        matrix: discoverMatrix(reg).length,
      },
      null,
      2,
    ),
  );
}