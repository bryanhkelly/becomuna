import { loadReferenceRegistry } from './registry.mjs';
import { validateWebsiteSpec } from './validate-website.mjs';
import { LIMITS } from './limits.mjs';
import { validatePresentation } from './presentation.mjs';
import { brandColors } from './brand-colors.mjs';
import { validateMediaBindings } from './media.mjs';
import { componentDefinitions, validateComponentNode, assertRegion } from './component-contract.mjs';

function inspectComposition(comp, registry, errors, path = [], depth = 0, budget = { nodes: 0 }) {
  if (path.includes(comp.id)) {
    errors.push('cyclic composition reference: ' + [...path, comp.id].join(' -> '));
    return;
  }
  if (depth >= LIMITS.maxDepth) {
    errors.push('composition depth exceeds limit: ' + comp.id);
    return;
  }
  if (!Array.isArray(comp.regions) || !comp.regions.length) {
    errors.push('composition has no regions: ' + comp.id);
    return;
  }
  const chain = [...path, comp.id];
  function inspectNodes(nodes, level) {
    if (!Array.isArray(nodes) || level >= LIMITS.maxDepth) {
      errors.push('invalid or too-deep component tree: ' + comp.id);
      return;
    }
    for (const node of nodes) {
      if (++budget.nodes > LIMITS.maxNodes) {
        errors.push('composition node limit exceeded: ' + comp.id);
        return;
      }
      const nodeErrors=validateComponentNode(node);
      if(nodeErrors.length){errors.push(...nodeErrors.map(e=>`composition ${comp.id}: ${e}`));continue;}
      if (node.component === 'composition-ref') {
        const target = registry.index.compositions.get(node.ref);
        if (!target) errors.push(`composition ${comp.id}: unknown ref ${node.ref}`);
        else if (node.region && !target.regions?.some(r => r.id === node.region)) {
          errors.push(`composition ${comp.id}: unknown region ${node.region} in ${node.ref}`);
        } else inspectComposition(target, registry, errors, chain, level + 1, budget);
      }
      if (node.children?.length) inspectNodes(node.children, level + 1);
      if (budget.nodes > LIMITS.maxNodes) return;
    }
  }
  const regions = new Set();
  for (const region of comp.regions) {
    try { assertRegion(region); } catch(err) { errors.push('composition '+comp.id+': '+err.message); continue; }
    if (regions.has(region.id)) errors.push(`composition ${comp.id}: duplicate region ${region.id}`);
    regions.add(region.id);
    inspectNodes(region.components ?? [], depth + 1);
    if (budget.nodes > LIMITS.maxNodes) return;
  }
}

export function validateReferenceRegistry(registry = loadReferenceRegistry()) {
  const errors = [];
  const warnings = [];
  const declared=[...registry.index.components.values()];
  const implemented=componentDefinitions();
  const key=d=>d.component+'/'+d.variant;
  const byKey=(a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0;
  if(JSON.stringify(declared.sort(byKey))!==JSON.stringify(implemented.sort(byKey)))errors.push('Component catalog does not match governed vocabulary');

  for (const pack of registry.listPacks()) {
    errors.push(...validatePresentation(pack.presentation).map(e => `pack ${pack.id}: ${e}`));
    for (const [intent, compositionId] of Object.entries(pack.patterns ?? {})) {
      if (!compositionId) {
        errors.push(`pack ${pack.id}: missing composition for intent ${intent}`);
        continue;
      }
      const comp = registry.index.compositions.get(compositionId);
      if (!comp?.regions?.length) errors.push(`pack ${pack.id}: missing composition ${compositionId}`);
    }
  }

  for (const comp of registry.index.compositions.values()) {
    inspectComposition(comp, registry, errors);
  }

  for (const brand of registry.listBrands()) {
    try { brandColors(brand); } catch (err) { errors.push('brand ' + brand.id + ': ' + err.message); }
  }
  for (const website of registry.listWebsites()) {
    const v = validateWebsiteSpec(website);
    if (v.status !== 'passed') errors.push(...v.errors.map((e) => `website ${website.id}: ${e}`));
  }

  errors.push(...validateMediaBindings(registry.mediaLibrary, registry.listWebsites()));
  const productPacks = registry.listPacks().filter((p) => !p.acceptanceOnly);

  return {
    status: errors.length ? 'failed' : 'passed',
    errors,
    warnings,
    counts: {
      packs: registry.listPacks().length,
      productPacks: productPacks.length,
      compositions: registry.listCompositions().length,
      websites: registry.listWebsites().length,
      brands: registry.listBrands().length,
    },
  };
}