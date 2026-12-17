import privacidade from './privacidade.md?raw';
import termos from './termos.md?raw';
import { LEGAL_DATE, LEGAL_VERSION } from './versao';
import { fillLegal, mdToHtml } from './md.ts';

/**
 * Política de Privacidade e Termos de Uso (textos em privacidade.md e termos.md).
 * Abrem num diálogo (LegalDialog.svelte), com ou sem login, e pelos endereços
 * /#privacidade e /#termos. Para o Google e para divulgar, o build também gera as páginas
 * estáticas /privacidade/ e /termos/ (vite.config.ts, legalPages), que abrem sem JavaScript.
 */
export type LegalDoc = 'privacidade' | 'termos';

export const legalUi = $state({ doc: '' as '' | LegalDoc });

export const LEGAL_TITLE: Record<LegalDoc, string> = { privacidade: 'Política de Privacidade', termos: 'Termos de Uso' };

const SOURCE: Record<LegalDoc, string> = { privacidade, termos };

export function legalHtml(doc: LegalDoc): string {
  return mdToHtml(fillLegal(SOURCE[doc], LEGAL_VERSION, LEGAL_DATE));
}

/** Abre o documento pedido no endereço (/#privacidade, /#termos). */
export function legalFromHash() {
  const h = typeof location !== 'undefined' ? location.hash.replace(/^#\/?/, '') : '';
  if (h === 'privacidade' || h === 'termos') legalUi.doc = h;
}
