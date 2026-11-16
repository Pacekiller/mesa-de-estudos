import type { WidgetDef } from './types';

/** Tipos de widget disponíveis. Reativo: a barra se atualiza quando um tipo entra. */
export const registry = $state<{ defs: WidgetDef[] }>({ defs: [] });

export function registerWidget(def: WidgetDef) {
  const i = registry.defs.findIndex((d) => d.type === def.type);
  if (i >= 0) registry.defs[i] = def;
  else registry.defs.push(def);
}

export const getDef = (type: string) => registry.defs.find((d) => d.type === type);

export function unregisterWhere(test: (d: WidgetDef) => boolean) {
  registry.defs = registry.defs.filter((d) => !test(d));
}
