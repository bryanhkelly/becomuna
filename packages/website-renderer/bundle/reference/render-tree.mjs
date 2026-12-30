import { createBudget, enterNode, leaveNode } from './limits.mjs';
import { renderComponent } from './render-components.mjs';
import { escapeHtml } from './util.mjs';
import { resolveComposition } from './resolve-composition.mjs';
import { pageItems } from './util.mjs';
import { assertComponentNode, assertRegion } from './component-contract.mjs';

export function renderRegions(regions, ctx, budget, registry = null) {
  const out = [];
  const seen=new Set();
  for (const region of regions ?? []) {
    assertRegion(region);
    if(seen.has(region.id))throw new Error('Duplicate composition region: '+region.id);
    seen.add(region.id);
    enterNode(budget);
    const inner = renderNodes(region.components ?? [], ctx, budget, registry);
    // A region whose components had nothing to show leaves no empty labelled section behind.
    if (!inner.trim() && region.id !== 'masthead' && region.id !== 'footer') { leaveNode(budget); continue; }
    const tag = region.id === 'masthead' ? 'header' : region.id === 'footer' ? 'footer' : 'section';
    const labelled =
      region.id === 'masthead'
        ? ''
        : region.id === 'footer'
          ? ''
          : ` aria-label="${escapeHtml(region.id.replace(/-/g, ' '))}"`;
    out.push(`<${tag} class="wt-region" data-region="${escapeHtml(region.id)}"${labelled}>${inner}</${tag}>`);
    leaveNode(budget);
  }
  return out;
}

export function renderNodes(nodes, ctx, budget, registry = null) {
  const chunks = [];
  for (const node of nodes ?? []) {
    assertComponentNode(node);
    enterNode(budget);
    if (node.component === 'composition-ref') {
      if (!registry) throw new Error('composition-ref requires registry');
      const comp = resolveComposition(registry, node.ref);
      const pick = node.region
        ? (comp.regions ?? []).filter((r) => r.id === node.region)
        : (comp.regions ?? []).filter((r) => r.id !== 'masthead' && r.id !== 'footer');
      if (!pick.length) throw new Error('Composition reference selects no regions: ' + node.ref);
      chunks.push(renderRegions(pick, ctx, budget, registry).join('\n'));
      leaveNode(budget);
      continue;
    }
    if (node.repeat === 'page-items') {
      const items = pageItems(ctx.page, ctx.website, ctx.websiteIndex);
      const childNodes =
        node.children ?? [{ component: 'item-row', variant: node.variant ?? 'default' }];
      for (const item of items) {
        const itemCtx = { ...ctx, repeatItem: item };
        chunks.push(renderNodes(childNodes, itemCtx, budget, registry));
      }
      leaveNode(budget);
      continue;
    }
    chunks.push(renderComponent(node, ctx, budget));
    if (node.children?.length) {
      chunks.push(renderNodes(node.children, ctx, budget, registry));
    }
    leaveNode(budget);
  }
  return chunks.join('\n');
}
/** Content components own their page title; an intro is used only when none is present.
 * Use the same bounded composition traversal and reference-region semantics as rendering.
 */
const CONTENT_HEADING_COMPONENTS = new Set(['hero','detail-hero','article','contact','form-block','schedule','search','comparison','multimedia','information','campaign']);
export function hasContentHeading(regions, ctx, registry) {
  const budget = createBudget();
  function scanRegions(list) {
    for (const region of list ?? []) {
      assertRegion(region);
      enterNode(budget);
      const found = scanNodes(region.components ?? []);
      leaveNode(budget);
      if (found) return true;
    }
    return false;
  }
  function scanNodes(nodes) {
    for (const node of nodes ?? []) {
      assertComponentNode(node);
      enterNode(budget);
      let found = false;
      if (node.component === 'composition-ref') {
        const comp = resolveComposition(registry, node.ref);
        const pick = node.region ? comp.regions.filter(r => r.id === node.region)
          : comp.regions.filter(r => r.id !== 'masthead' && r.id !== 'footer');
        if (!pick.length) throw new Error('Composition reference selects no regions: ' + node.ref);
        found = scanRegions(pick);
      } else if (node.repeat === 'page-items') {
        if (pageItems(ctx.page, ctx.website, ctx.websiteIndex).length) found = scanNodes(node.children ?? []);
      } else {
        found = CONTENT_HEADING_COMPONENTS.has(node.component) || scanNodes(node.children ?? []);
      }
      leaveNode(budget);
      if (found) return true;
    }
    return false;
  }
  return scanRegions(regions);
}
